@echo off
echo ====================================================
echo Starting Kuberix Mobile Application (Expo)...
echo ====================================================
echo.
echo Scan the QR code using Expo Go on your Android/iPhone!
echo.
cd /d "%~dp0mobile"
npm run start
pause
