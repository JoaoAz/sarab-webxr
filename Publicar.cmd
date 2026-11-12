@echo off
rem Gera a versao estatica em dist\ e pre-visualiza-a em http://localhost:5191
cd /d "%~dp0"
where npm >nul 2>nul || (echo Falta o Node.js: instala-o de https://nodejs.org & pause & exit /b 1)
if not exist node_modules (call npm install || (pause & exit /b 1))
call npm run build && call npx vite preview --open
pause
