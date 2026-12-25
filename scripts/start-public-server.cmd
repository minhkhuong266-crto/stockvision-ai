@echo off
rem Bam dup tep nay de mo may chu StockVision AI ra Internet. Dong cua so de tat may chu.
rem Them tham so nhu khi goi tep .ps1, vi du:  start-public-server.cmd -Publish
chcp 65001 >nul
title StockVision AI - may chu cong khai
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-public-server.ps1" %*
echo.
pause
