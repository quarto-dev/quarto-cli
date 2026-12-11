if NOT DEFINED WIN_CONFIG_TRANSLATED call %~dp0\..\..\src\store_win_configuration.bat
call %~dp0\..\..\..\win_configuration.bat

if NOT DEFINED QUARTO_DENO (
  SET QUARTO_DENO=%~dp0\..\..\dist\bin\tools\x86_64\deno.exe
)

set DENO_DIR=%~dp0\..\..\..\src\resources\deno_std\cache
REM deno_std.lock is frozen: a stale lockfile fails the download instead of being
REM rewritten. Pass --update-lock as the first argument to update it.
SET "FROZEN_FLAG=--frozen"
IF "%~1"=="--update-lock" SET "FROZEN_FLAG=--frozen=false"
%QUARTO_DENO% cache --allow-import --no-config --unstable-ffi --lock %~dp0\..\..\..\src\resources\deno_std\deno_std.lock %FROZEN_FLAG% %~dp0\deno_std.ts
