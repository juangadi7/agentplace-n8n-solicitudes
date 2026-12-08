@echo off
title Copiar secreto al portapapeles
powershell -NoProfile -Command "Get-Content -Raw (Join-Path $env:USERPROFILE .secretos\webhook-secreto-agentplace.txt) | ForEach-Object { $_.Trim() } | Set-Clipboard"
echo Secreto copiado al portapapeles. Pegalo con Ctrl+V en Agentplace y pulsa Save.
pause
