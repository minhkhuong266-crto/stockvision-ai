# Mở máy chủ API StockVision AI trên máy này ra Internet qua đường hầm HTTPS của Cloudflare (quick tunnel).
#
#   .\scripts\start-public-server.ps1                  mở máy chủ + đường hầm, in địa chỉ để nhập trong ứng dụng
#   .\scripts\start-public-server.ps1 -Publish         như trên, rồi gắn địa chỉ vào ứng dụng trên GitHub Pages (biến API_URL + build lại)
#   .\scripts\start-public-server.ps1 -Admin a@b.com   cấp quyền quản trị cho tài khoản đã đăng ký rồi thoát
#
# Máy chủ chạy ở chế độ production với cấu hình riêng trong backend\.env.production (tự tạo lần đầu, kèm khóa ký ngẫu nhiên)
# và cơ sở dữ liệu riêng data\stockvision-prod.db – không đụng tới bản chạy thử trên máy.
# Dừng: bấm Ctrl+C hoặc đóng cửa sổ. Địa chỉ đường hầm ĐỔI mỗi lần chạy lại. Chi tiết: docs\trien-khai-may-chu.md
param(
    [int]$Port = 8010,
    [switch]$Publish,
    [string]$Admin = "",
    [string]$Repo = ""
)

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$venvPy = Join-Path $backend ".venv\Scripts\python.exe"
$envFile = Join-Path $backend ".env.production"
$dataDir = Join-Path $root "data"
$logDir = Join-Path $dataDir "logs"

function Write-Step($text) { Write-Host "» $text" -ForegroundColor Cyan }
function Write-Fail($text) { Write-Host "✗ $text" -ForegroundColor Red }

function Find-Tool($name, $candidates) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
    return $null
}

function Stop-Tree($proc) {
    if ($proc -and -not $proc.HasExited) { & taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null }
}

function Show-LogTail($path, $lines = 15) {
    if (Test-Path $path) { Get-Content $path -Tail $lines -Encoding UTF8 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray } }
}

# ---------------------------------------------------------------- chuẩn bị
if (-not (Test-Path $venvPy)) {
    Write-Fail "Chưa có môi trường Python của backend. Chạy .\scripts\start-windows.ps1 một lần trước."
    exit 1
}
New-Item -ItemType Directory -Force $logDir | Out-Null

if (-not (Test-Path $envFile)) {
    Write-Step "Tạo cấu hình máy chủ công khai: backend\.env.production"
    $bytes = New-Object byte[] 48
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_")
    $dbPath = (Join-Path $dataDir "stockvision-prod.db").Replace("\", "/")
    $lines = @(
        "# Cấu hình máy chủ công khai – tạo bởi scripts/start-public-server.ps1.",
        "# KHÔNG đưa tệp này lên GitHub (đã có trong .gitignore). Các biến không ghi ở đây lấy từ backend/.env.",
        "ENVIRONMENT=production",
        "JWT_SECRET=$secret",
        "DATABASE_URL=sqlite:///$dbPath",
        "# Xác thực bằng header Authorization nên cho mọi nguồn gọi là an toàn; có thể thu hẹp thành https://<tai-khoan>.github.io",
        "CORS_ORIGINS=*",
        "TRUST_PROXY=true",
        "SEED_TEST_ACCOUNTS=false"
    )
    # UTF-8 không BOM: BOM ở đầu tệp làm hỏng tên biến đầu tiên khi backend đọc.
    [IO.File]::WriteAllLines($envFile, $lines, (New-Object System.Text.UTF8Encoding($false)))
}
$env:SV_ENV_FILE = $envFile
$env:PYTHONUTF8 = "1"
# Ghi PUBLISH_API_URL=true vào backend\.env.production để lần nào chạy (kể cả bấm đúp tệp .cmd) cũng tự gắn địa chỉ như -Publish.
if (-not $Publish -and (Select-String -Path $envFile -Pattern '^\s*PUBLISH_API_URL\s*=\s*(1|true|yes|on)\s*$' -Quiet)) { $Publish = $true }

if ($Admin) {
    Push-Location $backend
    & $venvPy -m app.manage make-admin $Admin
    $code = $LASTEXITCODE
    Pop-Location
    exit $code
}

$cloudflared = Find-Tool "cloudflared" @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe")
if (-not $cloudflared) {
    Write-Fail "Chưa cài cloudflared. Cài một lần bằng lệnh: winget install Cloudflare.cloudflared"
    exit 1
}
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    Write-Fail "Cổng $Port đang có chương trình khác dùng (có thể máy chủ này đang chạy ở cửa sổ khác). Đóng nó hoặc chạy lại với -Port <số khác>."
    exit 1
}

# Giữ máy không ngủ trong lúc script chạy (tự hết hiệu lực khi script dừng; gập màn hình laptop vẫn có thể làm máy ngủ).
try {
    Add-Type -Namespace SV -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
    [void][SV.Power]::SetThreadExecutionState([uint32]2147483649)  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
} catch { }

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$serverLog = Join-Path $logDir "server-$stamp.log"
$tunnelLog = Join-Path $logDir "tunnel-$stamp.log"
$server = $null
$tunnel = $null

try {
    # ------------------------------------------------------------ máy chủ API
    Write-Step "Khởi động máy chủ API (production) ở cổng $Port..."
    $server = Start-Process -FilePath $venvPy -WorkingDirectory $backend -NoNewWindow -PassThru `
        -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$Port", "--proxy-headers", "--forwarded-allow-ips", "127.0.0.1") `
        -RedirectStandardOutput "$serverLog.out" -RedirectStandardError $serverLog
    $ready = $false
    # Máy chủ chỉ mở cổng sau khi nạp và tính xong dữ liệu. Với dữ liệu thật, lần đầu mất khoảng 3 phút (tải 3 năm lịch sử) -> chờ tối đa 10 phút.
    Write-Host "  Đang nạp dữ liệu (dữ liệu thật: lần đầu khoảng 3 phút, các lần sau khoảng 2 phút)..." -ForegroundColor DarkGray
    for ($i = 0; $i -lt 300 -and -not $server.HasExited; $i++) {
        Start-Sleep -Seconds 2
        try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 5
            if ($h.status -eq "ok") { $ready = $true; break }
        } catch { }
    }
    if (-not $ready) {
        Write-Fail "Máy chủ API không khởi động được. Nhật ký ($serverLog):"
        Show-LogTail $serverLog
        exit 1
    }
    Write-Host "  Máy chủ API đã sẵn sàng (dữ liệu: $($h.data.mode), đến ngày $($h.data.as_of))." -ForegroundColor Green
    if ($h.data.error) { Write-Fail "Nguồn dữ liệu đang lỗi, máy chủ giữ dữ liệu cũ: $($h.data.error)" }

    # ------------------------------------------------------------ đường hầm
    Write-Step "Mở đường hầm Cloudflare..."
    $tunnel = Start-Process -FilePath $cloudflared -NoNewWindow -PassThru `
        -ArgumentList @("tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:$Port") `
        -RedirectStandardOutput "$tunnelLog.out" -RedirectStandardError $tunnelLog
    $url = $null
    for ($i = 0; $i -lt 45 -and -not $tunnel.HasExited -and -not $url; $i++) {
        Start-Sleep -Seconds 2
        $text = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
        if ($text -match "https://[a-z0-9-]+\.trycloudflare\.com") { $url = $Matches[0] }
    }
    if (-not $url) {
        Write-Fail "Không lấy được địa chỉ đường hầm. Nhật ký ($tunnelLog):"
        Show-LogTail $tunnelLog
        exit 1
    }

    # Tên miền mới cần vài giây để có hiệu lực; hỏi quá sớm thì Windows nhớ kết quả "không tồn tại" nên phải xóa bộ nhớ DNS khi thử lại.
    $reachable = $false
    Start-Sleep -Seconds 8
    for ($i = 0; $i -lt 12 -and -not $reachable; $i++) {
        try {
            $h2 = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 10
            if ($h2.status -eq "ok") { $reachable = $true }
        } catch {
            & ipconfig.exe /flushdns | Out-Null
            Start-Sleep -Seconds 5
        }
    }

    # ------------------------------------------------------------ gắn địa chỉ vào ứng dụng (tùy chọn)
    $published = $false
    $appUrl = $null
    $git = Find-Tool "git" @("$env:ProgramFiles\Git\cmd\git.exe")
    $slug = $Repo
    if (-not $slug -and $git) {
        $remote = & $git -C $root remote get-url origin
        if ("$remote" -match "github\.com[:/]+([^/]+)/([^/]+?)(\.git)?$") { $slug = "$($Matches[1])/$($Matches[2])" }
    }
    if ($slug) { $appUrl = "https://$(($slug -split '/')[0]).github.io/$(($slug -split '/')[1])/" }
    if ($Publish) {
        $gh = Find-Tool "gh" @("$env:ProgramFiles\GitHub CLI\gh.exe")
        if (-not $gh -or -not $slug) {
            Write-Fail "Không gắn được địa chỉ vào ứng dụng: thiếu GitHub CLI (gh) hoặc không xác định được kho GitHub."
        } else {
            Write-Step "Gắn địa chỉ máy chủ vào ứng dụng trên GitHub Pages ($slug)..."
            & $gh variable set API_URL --body $url --repo $slug
            if ($LASTEXITCODE -eq 0) { & $gh workflow run deploy-pages.yml --repo $slug --ref main }
            if ($LASTEXITCODE -eq 0) {
                Start-Sleep -Seconds 6
                $runId = & $gh run list --workflow deploy-pages.yml --repo $slug --limit 1 --json databaseId --jq ".[0].databaseId"
                if ($runId) { & $gh run watch $runId --repo $slug --exit-status --interval 10 | Out-Null }
                $published = ($LASTEXITCODE -eq 0)
            }
            if (-not $published) { Write-Fail "Gắn địa chỉ chưa thành công (xem tab Actions của kho). Vẫn có thể nhập địa chỉ bằng tay trong ứng dụng." }
        }
    }

    # ------------------------------------------------------------ tóm tắt
    Write-Host ""
    Write-Host "================================================================" -ForegroundColor Green
    Write-Host "  ĐỊA CHỈ MÁY CHỦ:  $url" -ForegroundColor Green
    Write-Host "================================================================" -ForegroundColor Green
    if (-not $reachable) { Write-Host "  (Máy này chưa tự gọi được địa chỉ trên – thường do DNS chậm cập nhật; điện thoại vẫn có thể vào được. Thử lại sau 1 phút.)" -ForegroundColor Yellow }
    if ($published) {
        Write-Host "  Ứng dụng $appUrl đã nhận địa chỉ này – mở lại ứng dụng trên điện thoại là dùng được."
    } else {
        Write-Host "  Trong ứng dụng$(if ($appUrl) { " ($appUrl)" }): màn hình Kết nối máy chủ (hoặc Tài khoản → Máy chủ) → nhập địa chỉ trên."
    }
    Write-Host "  Máy tính phải bật và có mạng. Dừng máy chủ: bấm Ctrl+C hoặc đóng cửa sổ này."
    Write-Host "  Nhật ký: $logDir"
    Write-Host ""
    Set-Content -Path (Join-Path $dataDir "public-url.txt") -Value $url -Encoding ascii

    while (-not $server.HasExited -and -not $tunnel.HasExited) { Start-Sleep -Seconds 5 }
    if ($server.HasExited) { Write-Fail "Máy chủ API đã dừng. Nhật ký:"; Show-LogTail $serverLog }
    else { Write-Fail "Đường hầm đã dừng. Nhật ký:"; Show-LogTail $tunnelLog }
    exit 1
}
finally {
    Stop-Tree $tunnel
    Stop-Tree $server
    Remove-Item (Join-Path $dataDir "public-url.txt") -ErrorAction SilentlyContinue
}
