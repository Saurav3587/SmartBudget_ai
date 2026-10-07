Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "Starting SmartBudget AI Backend & Frontend Server..." -ForegroundColor Green
Write-Host "====================================================" -ForegroundColor Cyan
Set-Location "$PSScriptRoot\backend"
& "venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
