@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动本地预览：http://localhost:8080/
start "" "http://localhost:8080/"
node serve.mjs
pause
