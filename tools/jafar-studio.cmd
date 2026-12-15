@echo off
rem Opens the Jafar Live studio in its own Chrome window that keeps tracking while SF6 covers it.
rem Chrome normally slows pages it thinks you can't see; these flags turn that off for this window only.
rem It uses its own Chrome profile (flags only apply to a fresh Chrome process), so allow camera + mic once the first time.
rem Usage: tools\jafar-studio.cmd [url]   default http://localhost:5173/
set "URL=%~1"
if "%URL%"=="" set "URL=http://localhost:5173/"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
start "" "%CHROME%" --user-data-dir="%LocalAppData%\JafarStudio" --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --app="%URL%"
