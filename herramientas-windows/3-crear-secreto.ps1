# Genera la contraseña del webhook en ESTE PC, la guarda en .secretos y la carga en n8n.
# Nadie más la ve: no se muestra en pantalla ni sale del ordenador.
# Uso: .\3-crear-secreto.ps1 -CredId <id de la credencial Header Auth en n8n>
param([Parameter(Mandatory = $true)][string]$CredId)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE '.secretos'
$fich = Join-Path $dir 'webhook-secreto-agentplace.txt'
if (Test-Path $fich) {
  $secreto = (Get-Content $fich -Raw).Trim()
  Write-Host 'Ya existía una contraseña en .secretos; se reutiliza.'
} else {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secreto = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
  Set-Content -Path $fich -Value $secreto -NoNewline -Encoding ascii
  Write-Host "Contraseña creada y guardada en $fich"
}
$cred = @(@{ id = $CredId; name = 'Agentplace · X-Webhook-Secret'; type = 'httpHeaderAuth'; data = @{ name = 'X-Webhook-Secret'; value = $secreto } })
$tmp = Join-Path $env:TEMP ('cred-' + [guid]::NewGuid() + '.json')
try {
  # sin BOM: PowerShell 5 lo añade con -Encoding utf8 y n8n no puede leer el JSON
  [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $cred -Depth 5), (New-Object Text.UTF8Encoding($false)))
  $ErrorActionPreference = 'Continue'
  $log = Join-Path $PSScriptRoot 'crear-secreto.log'
  $salida = & n8n import:credentials --input="$tmp" 2>&1 | Out-String
  # el log nunca incluye la contraseña
  Set-Content -Path $log -Value ("exit=" + $LASTEXITCODE + "`n" + $salida.Replace($secreto, '***'))
  Write-Host $salida.Replace($secreto, '***')
  if ($LASTEXITCODE -eq 0) { Write-Host 'Credencial cargada en n8n.' } else { Write-Host 'n8n devolvio un error: mira crear-secreto.log' }
} finally {
  if (Test-Path $tmp) { Remove-Item $tmp -Force }
}
