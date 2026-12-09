@echo off
rem Installs the build watcher task that also runs when nobody is signed in (asks for administrator rights and your Windows password)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0install-signed-out-watcher.ps1\"'"
