@echo off
cd /d "%~dp0"
title PS Cloud Controle
echo Abrindo PS Cloud Controle em http://localhost:3000
start "" http://localhost:3000
node server.js
pause
