@echo off
echo ====================================================
echo Starting SmartBudget AI Backend ^& Frontend Server...
echo ====================================================
echo.
cd /d "%~dp0backend"
"venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
pause
