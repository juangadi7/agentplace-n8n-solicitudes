@echo off
title Tunel Cloudflare (demo Agentplace)
where cloudflared >nul 2>nul || winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
where cloudflared >nul 2>nul || set "PATH=%PATH%;C:\Program Files (x86)\cloudflared;C:\Program Files\cloudflared"
echo Tunel hacia http://localhost:5678. No cierres esta ventana. La URL queda en tunel.log
cloudflared tunnel --url http://localhost:5678 2> "%~dp0..\tunel.log"
pause
