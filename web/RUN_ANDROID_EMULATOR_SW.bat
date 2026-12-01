@echo off
rem Low-resolution Android emulator for StormPath UI checks.
rem Software rendering: slower, but more stable than host-GPU mode on this PC.
set "EMULATOR=%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe"
if not exist "%EMULATOR%" (
  echo Android emulator.exe not found at %%EMULATOR%%
  pause
  exit /b 1
)
"%EMULATOR%" -avd StormPath_Pixel_SW -no-snapshot-load
