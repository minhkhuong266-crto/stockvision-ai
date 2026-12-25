# Sao lưu khi chạy cục bộ bằng SQLite trên Windows. Dùng: .\scripts\backup-windows.ps1 [thư mục đích]
param([string]$Dest = ".\backups")
$root = Split-Path -Parent $PSScriptRoot
$db = Join-Path $root "backend\stockvision.db"
if (-not (Test-Path $db)) { Write-Error "Không thấy $db"; exit 1 }
New-Item -ItemType Directory -Force $Dest | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
# Sao chép an toàn qua lệnh .backup của sqlite (qua Python, không cần cài sqlite3.exe)
$py = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) { $py = "python" }
$out = Join-Path (Resolve-Path $Dest) "stockvision-$stamp.db"
& $py -c "import sqlite3,sys; src=sqlite3.connect(sys.argv[1]); dst=sqlite3.connect(sys.argv[2]); src.backup(dst); dst.close(); src.close()" $db $out
Copy-Item (Join-Path $root "backend\.env") (Join-Path $Dest "env-$stamp.bak") -ErrorAction SilentlyContinue
Get-ChildItem $Dest -Filter "stockvision-*.db" | Sort-Object LastWriteTime -Descending | Select-Object -Skip 14 | Remove-Item -Force
Write-Host "Đã sao lưu: $out" -ForegroundColor Green
