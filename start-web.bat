@echo off
cd /d "%~dp0web"
if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install
)
echo Starting AI Typing Learner at http://localhost:5173 ...
call npm run dev
pause
