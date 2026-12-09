@echo off
rem Removes the signed-out build watcher task (the normal one stays)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0install-signed-out-watcher.ps1\" -Remove'"
