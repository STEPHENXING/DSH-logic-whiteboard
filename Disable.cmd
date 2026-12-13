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
"%N%" "%~dp0install.cjs" --disable
set "RESULT=%errorlevel%"
if not defined BOARD_NO_PAUSE pause
exit /b %RESULT%
