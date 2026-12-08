@echo off
title Cargar clave de Google en n8n
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp04-cargar-clave-google.ps1" -CredId %1
pause
