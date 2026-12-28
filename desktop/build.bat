@echo off
REM SysML Modelleyici - Windows exe ve kurulum paketi
REM Gereksinim: Go 1.23+, Python 3 (pip install markdown), kurulum paketi icin Inno Setup 6; ilk derlemede internet
REM Yalniz tasinabilir exe: build.bat --yalniz-exe
if "%1"=="--yalniz-exe" (python "%~dp0..\tools\paket.py") else (python "%~dp0..\tools\paket.py" --kurulum)
exit /b %errorlevel%
