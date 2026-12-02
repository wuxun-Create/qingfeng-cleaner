@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo 未找到 Node.js，请先安装 Node.js 18 或更高版本。
  echo 下载地址：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

echo.
echo 正在启动「清风清理」...
echo 浏览器会自动打开；如果没有，请访问终端里显示的地址。
echo.

node server.js --open
pause
