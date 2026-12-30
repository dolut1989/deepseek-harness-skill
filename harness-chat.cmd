@echo off
setlocal DisableDelayedExpansion
set "APP=%LOCALAPPDATA%\Programs\DeepSeek Harness\DeepSeek Harness.exe"
set "CLI=%USERPROFILE%\.codex\skills\deepseek-harness\scripts\cli.cjs"
if not exist "%APP%" (
  echo DeepSeek Harness Desktop not found. 1>&2
  exit /b 1
)
if not exist "%CLI%" (
  echo DeepSeek Harness skill not found. 1>&2
  exit /b 1
)
set "ELECTRON_RUN_AS_NODE=1"
"%APP%" --expose-internals "%CLI%" %*
exit /b %errorlevel%
