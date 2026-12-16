@echo off
setlocal
chcp 65001 >nul
set "NODE_OPTIONS="
set "NODE_PATH="
set "ROOT=%~dp0"
set "N=%ROOT%app\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
if not exist "%N%" (
  echo 找不到便携版 DeepSeek Harness，请先完整解压整个 ZIP，再双击本文件。
  pause
  exit /b 1
)
"%N%" "%ROOT%board\portable-launch.cjs" "%ROOT%app\DeepSeek Harness\DeepSeek Harness.exe"
set "RESULT=%errorlevel%"
if not "%RESULT%"=="0" pause
exit /b %RESULT%