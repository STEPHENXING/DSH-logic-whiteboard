@echo off
setlocal
chcp 65001 >nul
set "NODE_OPTIONS="
set "NODE_PATH="
set "N=%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
if exist "%N%" goto run
set "N="
for %%X in (node.exe) do set "N=%%~$PATH:X"
if defined N goto run
echo Please install DeepSeek Harness Desktop or Node.js 22.13+.
pause
exit /b 1
:run
echo DSH 白板输入框命令 - 桌面版兼容性测试
echo 仅在完整输入「登记到 DSH 白板」时登记，请先确认客户端支持钩子。
echo 如果钩子未生效，命令可能作为普通消息发给模型。也可用 Ctrl+Alt+B。
choice /C 123Q /M "1 Codex / 2 Claude Desktop / 3 Antigravity / Q Exit"
if errorlevel 4 exit /b 0
set "APP=codex"
if errorlevel 2 set "APP=claude"
if errorlevel 3 set "APP=agy"
choice /C 12Q /M "1 Enable / 2 Disable / Q Exit"
if errorlevel 3 exit /b 0
set "MODE=enable"
if errorlevel 2 set "MODE=disable"
"%N%" "%~dp0setup-hooks.cjs" %APP% %MODE%
set "RESULT=%errorlevel%"
pause
exit /b %RESULT%
