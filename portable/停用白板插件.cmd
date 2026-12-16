@echo off
setlocal
chcp 65001 >nul
set "NODE_OPTIONS="
set "NODE_PATH="
set "ROOT=%~dp0"
set "N=%ROOT%app\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
echo 停用前请先从 DSH「应用」菜单选择「退出」。白板数据会保留。
"%N%" "%ROOT%board\install.cjs" --disable
pause