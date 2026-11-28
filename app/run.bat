@echo off
set "WORKSPACE=%~dp0..\.local-workspace"
start "Shiguang Notebook" python "%~dp0server.py" --workspace "%WORKSPACE%" --port 8765
ping 127.0.0.1 -n 2 > nul
start "Shiguang Notebook UI" http://127.0.0.1:8765/
