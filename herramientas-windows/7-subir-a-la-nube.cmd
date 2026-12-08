@echo off
rem Sube credenciales y workflows al n8n de Render. Las claves salen de .secretos y del n8n local; no se muestran.
set /p URL=Direccion de n8n en Render (ej. https://brisa-n8n.onrender.com): 
set /p CHAT=Canal de Telegram (ej. @brisaclima_demo): 
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp07-subir-a-la-nube.ps1" -Url "%URL%" -ChatId "%CHAT%"
pause
