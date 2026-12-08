@echo off
title Crear secreto del webhook
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp03-crear-secreto.ps1" -CredId %1
pause
