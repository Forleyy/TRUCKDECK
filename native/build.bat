@echo off
rem Builds truckdeck.dll (and the test host) with the installed Visual Studio C++ tools.
setlocal enabledelayedexpansion
cd /d "%~dp0"
if not defined VSCMD_VER (
  for %%E in (Insiders Preview Community Professional Enterprise BuildTools) do for %%V in (18 2022 2026) do (
    if not defined VCV if exist "%ProgramFiles%\Microsoft Visual Studio\%%V\%%E\VC\Auxiliary\Build\vcvars64.bat" set "VCV=%ProgramFiles%\Microsoft Visual Studio\%%V\%%E\VC\Auxiliary\Build\vcvars64.bat"
  )
  if not defined VCV ( echo Visual Studio C++ introuvable & exit /b 1 )
  call "!VCV!" >nul
)
if not exist build mkdir build
cl /nologo /std:c++17 /O2 /EHsc /MT /W3 /LD /Isdk\include truckdeck.cpp /Fobuild\ /Febuild\truckdeck.dll /link /Brepro /DEF:truckdeck.def || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /W3 /Isdk\include fakegame.cpp /Fobuild\ /Febuild\fakegame.exe || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /W3 gamekeys.cpp /Fobuild\ /Febuild\gamekeys.exe /link /Brepro user32.lib || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /W3 keysink.cpp /Fobuild\ /Febuild\keysink.exe /link user32.lib || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /W3 keytest.cpp /Fobuild\ /Febuild\keytest.exe /link user32.lib || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /W3 /LD /DTRUCKDECK_PORT=45211 /Isdk\include truckdeck.cpp /Fobuild\test- /Febuild\truckdeck-test.dll /link /Brepro /DEF:truckdeck.def || exit /b 1
