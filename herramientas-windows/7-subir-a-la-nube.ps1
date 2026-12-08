# Sube a n8n en la nube las credenciales y los dos workflows, y los activa.
# Las claves se leen de .secretos y del n8n local; nunca se escriben en pantalla ni en el log.
# Uso: .\7-subir-a-la-nube.ps1 -Url https://brisa-n8n.onrender.com -ChatId @brisaclima_demo
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [Parameter(Mandatory = $true)][string]$ChatId,
  [string]$SheetId = '1HVHvC-rI_7RUyGgCFoxesQvBugAPHlvSFKjZK2JjvC0'
)
$ErrorActionPreference = 'Stop'
$Url = $Url.Trim().TrimEnd('/')
$sec = Join-Path $env:USERPROFILE '.secretos'
$apiKey = (Get-Content (Join-Path $sec 'n8n-nube-api-key.txt') -Raw).Trim()
$webhookSecret = (Get-Content (Join-Path $sec 'webhook-secreto-agentplace.txt') -Raw).Trim()
$sa = Get-Content (Join-Path $sec 'google-sa-demo-agentplace.json') -Raw | ConvertFrom-Json
$secretos = @($apiKey, $webhookSecret, $sa.private_key)
$estadoFich = Join-Path $PSScriptRoot 'nube-ids.json'
$estado = if (Test-Path $estadoFich) { Get-Content $estadoFich -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
$log = Join-Path $PSScriptRoot 'subir-a-la-nube.log'
Set-Content $log ("Inicio " + (Get-Date -Format s))
function Limpia([string]$t) { foreach ($s in $script:secretos) { if ($s) { $t = $t.Replace($s, '***') } }; return $t }
function Nota([string]$t) { $t = Limpia $t; Write-Host $t; Add-Content $log $t }
function Api([string]$metodo, [string]$ruta, $cuerpo) {
  $p = @{ Method = $metodo; Uri = "$Url/api/v1$ruta"; Headers = @{ 'X-N8N-API-KEY' = $apiKey } }
  if ($null -ne $cuerpo) {
    $p.ContentType = 'application/json; charset=utf-8'
    $p.Body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $cuerpo -Depth 60 -Compress))
  } elseif ($metodo -ne 'GET') {
    # POST sin datos (activar/desactivar): n8n exige que sea JSON
    $p.ContentType = 'application/json; charset=utf-8'
    $p.Body = [Text.Encoding]::UTF8.GetBytes('{}')
  }
  try { return Invoke-RestMethod @p }
  catch { throw (Limpia ("$metodo $ruta -> " + $_.Exception.Message + ' ' + (CuerpoError $_))) }
}
function CuerpoError($e) {
  # PowerShell 5 no enseña el cuerpo de la respuesta de error: se lee a mano
  if ($e.ErrorDetails -and $e.ErrorDetails.Message) { return $e.ErrorDetails.Message }
  try { $r = New-Object IO.StreamReader($e.Exception.Response.GetResponseStream()); return $r.ReadToEnd() } catch { return '' }
}
function Guarda($k, $v) { $script:estado | Add-Member -NotePropertyName $k -NotePropertyValue $v -Force; ($script:estado | ConvertTo-Json) | Set-Content $script:estadoFich }

# 1) Token del bot: se saca del n8n local (exportación temporal que se borra al terminar)
$tmp = Join-Path $env:TEMP ('creds-' + [guid]::NewGuid() + '.json')
try {
  $ErrorActionPreference = 'Continue'
  & n8n export:credentials --all --decrypted --output="$tmp" 2>&1 | Out-Null
  $ErrorActionPreference = 'Stop'
  if (-not (Test-Path $tmp)) { throw 'No se pudo leer el n8n local (¿esta instalado?).' }
  $tg = (Get-Content $tmp -Raw | ConvertFrom-Json) | Where-Object { $_.type -eq 'telegramApi' } | Select-Object -First 1
  if (-not $tg) { throw 'No hay credencial de Telegram en el n8n local.' }
  $tgToken = $tg.data.accessToken
  $secretos += $tgToken
} finally { if (Test-Path $tmp) { Remove-Item $tmp -Force } }

# 2) Credenciales (solo se crean una vez; los ID se guardan en nube-ids.json)
$creds = @(
  @{ k = 'cred_google'; name = 'Google · cuenta de servicio demo'; type = 'googleApi'; data = @{ email = $sa.client_email; privateKey = $sa.private_key; region = 'global'; impersonate = $false; httpNode = $false } },
  @{ k = 'cred_telegram'; name = 'Telegram · avisos demo'; type = 'telegramApi'; data = @{ accessToken = $tgToken; baseUrl = 'https://api.telegram.org' } },
  @{ k = 'cred_webhook'; name = 'Agentplace · X-Webhook-Secret'; type = 'httpHeaderAuth'; data = @{ name = 'X-Webhook-Secret'; value = $webhookSecret } },
  @{ k = 'cred_api'; name = 'n8n API · solo lectura demo'; type = 'httpHeaderAuth'; data = @{ name = 'X-N8N-API-KEY'; value = $apiKey } }
)
foreach ($c in $creds) {
  if ($estado.PSObject.Properties[$c.k]) { Nota "Credencial ya creada: $($c.name)"; continue }
  # Se ajustan los campos a lo que pide esta versión de n8n (GET /credentials/schema/<tipo>)
  $esq = Api 'GET' "/credentials/schema/$($c.type)" $null
  $props = @(); if ($esq.properties) { $props = $esq.properties.PSObject.Properties.Name }
  Nota ("Esquema $($c.type): " + ($props -join ', ') + ' | obligatorios: ' + (@($esq.required) -join ', '))
  $data = @{}
  foreach ($k in $c.data.Keys) { if ($props.Count -eq 0 -or $props -contains $k) { $data[$k] = $c.data[$k] } }
  $r = Api 'POST' '/credentials' @{ name = $c.name; type = $c.type; data = $data }
  Guarda $c.k $r.id
  Nota "Credencial creada: $($c.name) ($($r.id))"
}
$ids = @{
  'Google · cuenta de servicio demo' = $estado.cred_google; 'Telegram · avisos demo' = $estado.cred_telegram
  'Agentplace · X-Webhook-Secret' = $estado.cred_webhook; 'n8n API · solo lectura demo' = $estado.cred_api
}

# 3) Workflows: se ponen los ID de credencial, la hoja y el canal, y se activan.
#    Se sustituye texto en el JSON tal cual (sin reconstruirlo) para no alterar su estructura.
$wfDir = Join-Path $PSScriptRoot 'workflow'
if (-not (Test-Path $wfDir)) { $wfDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'workflow' }
foreach ($w in @(@{ k = 'wf_solicitudes'; f = 'solicitudes-climatizacion.json' }, @{ k = 'wf_estado'; f = 'estado-en-vivo.json' })) {
  $raw = [IO.File]::ReadAllText((Join-Path $wfDir $w.f), [Text.Encoding]::UTF8)
  foreach ($nombre in $ids.Keys) {
    $raw = [regex]::Replace($raw, '"id":\s*"REEMPLAZAR",(\s*)"name":\s*"' + [regex]::Escape($nombre) + '"', ('"id": "' + $ids[$nombre] + '",$1"name": "' + $nombre + '"'))
  }
  if ($raw.Contains('REEMPLAZAR')) { throw "Quedan credenciales sin asignar en $($w.f)" }
  $raw = $raw.Replace('PEGA_AQUI_EL_ID_DE_LA_HOJA', $SheetId).Replace('PEGA_AQUI_TU_CHAT_ID', $ChatId)
  $nombreWf = ($raw | ConvertFrom-Json).name
  $bytes = [Text.Encoding]::UTF8.GetBytes($raw)
  $p = @{ Headers = @{ 'X-N8N-API-KEY' = $apiKey }; ContentType = 'application/json; charset=utf-8'; Body = $bytes }
  try {
    if ($estado.PSObject.Properties[$w.k]) {
      $id = $estado.($w.k)
      try { Api 'POST' "/workflows/$id/deactivate" $null | Out-Null } catch {}
      Invoke-RestMethod -Method Put -Uri "$Url/api/v1/workflows/$id" @p | Out-Null
      Nota "Workflow actualizado: $nombreWf ($id)"
    } else {
      $r = Invoke-RestMethod -Method Post -Uri "$Url/api/v1/workflows" @p
      $id = $r.id
      Guarda $w.k $id
      Nota "Workflow creado: $nombreWf ($id)"
    }
  } catch {
    throw (Limpia ("Subiendo $($w.f) -> " + $_.Exception.Message + ' ' + (CuerpoError $_)))
  }
  Api 'POST' "/workflows/$id/activate" $null | Out-Null
  Nota "  activo"
}
Nota ''
Nota "Listo. Webhook del agente: $Url/webhook/climatizacion/solicitud"
Nota "Estado en vivo:           $Url/webhook/demo/estado"
