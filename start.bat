@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo 未找到 Python，请先安装 Python 3.10 或更高版本。
  echo 下载地址：https://www.python.org/downloads/
  echo.
  pause
  exit /b 1
)

if not exist "frontend\dist\index.html" goto build

goto launch

:build
echo.
echo 前端尚未构建，开始安装依赖并构建...
echo.
where npm >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js / npm，无法构建前端。
  echo 请安装 Node.js 18+ 后重试。
  echo.
  pause
  exit /b 1
)
if not exist "frontend\node_modules" (
  pushd frontend
  call npm install
  popd
  if errorlevel 1 (
    echo npm install 失败，请检查网络或代理设置。
    pause
    exit /b 1
  )
)
call npm run build
if errorlevel 1 (
  echo 前端构建失败。
  pause
  exit /b 1
)

:launch
echo.
echo 正在启动「清风清理」...
echo 会打开一个独立窗口，不占用浏览器。
echo.

python -m backend
pause
