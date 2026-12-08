@echo off
rem Uso: doble clic = prueba "nueva". Desde consola: prueba.cmd repetir | concurrencia
title Prueba demo Agentplace
set MODO=%1
if "%MODO%"=="" set MODO=nueva
cd /d "%~dp0.."
node test\pruebas.mjs %MODO%
pause
