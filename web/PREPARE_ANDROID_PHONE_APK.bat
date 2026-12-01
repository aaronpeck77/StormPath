@echo off
setlocal
set "SRC=%~dp0android\app\build\outputs\apk\debug\app-debug.apk"
set "OUT=%USERPROFILE%\Downloads\StormPath-android-debug.apk"

if not exist "%SRC%" (
  echo StormPath Android APK was not found:
  echo   %SRC%
  echo.
  echo Ask the dev side to build the Android debug APK first.
  pause
  exit /b 1
)

copy /Y "%SRC%" "%OUT%" >nul
if errorlevel 1 (
  echo Could not copy the APK to:
  echo   %OUT%
  pause
  exit /b 1
)

echo Copied Android APK to:
echo   %OUT%
echo.
echo Connect the Android phone by USB and copy this file to the phone's Download folder.
explorer /select,"%OUT%"
