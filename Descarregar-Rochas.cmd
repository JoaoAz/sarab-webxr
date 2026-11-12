@echo off
rem Descarrega rochas digitalizadas CC0 do Poly Haven para public\models\rocks\ (simplificadas para o Quest).
rem Depois reinicia o Iniciar-VR.cmd. Para escolher rochas: Descarregar-Rochas.cmd nome_1 nome_2 ...
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta o Node.js: instala-o de https://nodejs.org & pause & exit /b 1)
if not exist node_modules\three (call npm install || (pause & exit /b 1))
node tools\fetch-rocks.mjs %*
pause
