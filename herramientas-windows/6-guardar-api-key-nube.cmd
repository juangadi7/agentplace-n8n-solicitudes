@echo off
rem Guarda en .secretos la API key de n8n que acabas de copiar (Ctrl+C) en n8n > Settings > n8n API.
rem No se muestra en pantalla.
powershell -NoProfile -Command "$k=(Get-Clipboard -Raw).Trim(); if($k.Length -lt 20){Write-Host 'El portapapeles no parece una API key. Copiala en n8n y vuelve a abrir esto.'; exit 1}; $d=Join-Path $env:USERPROFILE '.secretos'; New-Item -ItemType Directory -Force $d | Out-Null; [IO.File]::WriteAllText((Join-Path $d 'n8n-nube-api-key.txt'), $k); Set-Clipboard -Value ' '; Write-Host 'API key guardada en .secretos (y borrada del portapapeles).'"
pause
