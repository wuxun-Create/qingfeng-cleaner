@echo off
chcp 65001 >nul
title 录入 GitHub Token
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "Write-Host '';" ^
  "Write-Host '  把 GitHub Personal Access Token 粘贴到下面，回车确认。' -ForegroundColor Cyan;" ^
  "Write-Host '  输入过程不会显示在屏幕上，也不会进入聊天记录。' -ForegroundColor DarkGray;" ^
  "Write-Host '';" ^
  "$s = Read-Host -Prompt '  Token' -AsSecureString;" ^
  "$b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s);" ^
  "try { $t = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) };" ^
  "if ([string]::IsNullOrWhiteSpace($t)) { Write-Host '  没有输入，已取消。' -ForegroundColor Yellow; exit 1 };" ^
  "[IO.File]::WriteAllText('%~dp0.token', $t.Trim());" ^
  "Write-Host '';" ^
  "Write-Host ('  已保存（长度 ' + $t.Trim().Length + ' 字符），可以关掉这个窗口了。') -ForegroundColor Green"
if errorlevel 1 pause
timeout /t 2 >nul
