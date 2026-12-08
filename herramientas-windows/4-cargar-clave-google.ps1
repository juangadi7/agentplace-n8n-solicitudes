# Lee la clave de la cuenta de servicio desde .secretos y la carga en la credencial de n8n.
# La clave no se muestra en pantalla ni sale del ordenador.
# Uso: .\4-cargar-clave-google.ps1 -CredId <id de la credencial Google Service Account en n8n>
param([Parameter(Mandatory = $true)][string]$CredId)
$ErrorActionPreference = 'Stop'
$json = Join-Path $env:USERPROFILE '.secretos\google-sa-demo-agentplace.json' # cambia la ruta si guardas la clave en otro sitio
$sa = Get-Content $json -Raw | ConvertFrom-Json
$cred = @(@{ id = $CredId; name = 'Google · cuenta de servicio demo'; type = 'googleApi'; data = @{ email = $sa.client_email; privateKey = $sa.private_key; region = 'global' } })
$tmp = Join-Path $env:TEMP ('cred-' + [guid]::NewGuid() + '.json')
try {
  [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $cred -Depth 5), (New-Object Text.UTF8Encoding($false)))
  $ErrorActionPreference = 'Continue'
  $salida = & n8n import:credentials --input="$tmp" 2>&1 | Out-String
  $limpia = $salida.Replace($sa.private_key, '***')
  Set-Content -Path (Join-Path $PSScriptRoot 'cargar-clave-google.log') -Value ("exit=" + $LASTEXITCODE + "`n" + $limpia)
  Write-Host $limpia
  if ($LASTEXITCODE -eq 0) { Write-Host 'Clave de Google cargada en n8n.' } else { Write-Host 'n8n devolvio un error: mira cargar-clave-google.log' }
} finally {
  if (Test-Path $tmp) { Remove-Item $tmp -Force }
}
