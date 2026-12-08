@echo off
rem Sube credenciales y workflows al n8n de Render. Las claves salen de .secretos y del n8n local; no se muestran.
set URL=https://brisa-n8n-bt8u.onrender.com
set CHAT=@brisaclima_demo
echo n8n en la nube: %URL%
echo Canal de Telegram: %CHAT%
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp07-subir-a-la-nube.ps1" -Url "%URL%" -ChatId "%CHAT%"
pause
