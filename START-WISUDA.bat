@echo off
title Wisuda Wirausaha AMIKOM - Server OBS
cd /d "%~dp0"
start "" "http://localhost:3000/"
node server.js
pause
