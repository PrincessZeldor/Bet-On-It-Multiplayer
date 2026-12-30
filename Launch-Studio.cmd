@echo off
cd /d "%~dp0"
py -3 Launch-Studio.py
if errorlevel 1 pause
