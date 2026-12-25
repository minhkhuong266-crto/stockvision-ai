# Khởi động StockVision AI trên Windows (backend + frontend) trong hai cửa sổ PowerShell.
# Chạy từ thư mục gốc dự án:  .\scripts\start-windows.ps1
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"

$venvPy = Join-Path $backend ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPy)) {
    Write-Host "Tạo môi trường ảo Python..." -ForegroundColor Cyan
    python -m venv (Join-Path $backend ".venv")
    & $venvPy -m pip install -r (Join-Path $backend "requirements.txt")
}
if (-not (Test-Path (Join-Path $backend ".env"))) { Copy-Item (Join-Path $backend ".env.example") (Join-Path $backend ".env") }
if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
    Write-Host "Cài đặt gói Node.js..." -ForegroundColor Cyan
    Push-Location $frontend; npm install; Pop-Location
}

Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$backend'; & '$venvPy' -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$frontend'; npm run dev"
Write-Host "Backend: http://127.0.0.1:8000/docs  |  Frontend: http://localhost:3000" -ForegroundColor Green
