param(
    [switch]$ResetKey,
    [switch]$ClearKey,
    [switch]$NoSave
)

$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
Set-Location $PSScriptRoot

$keyDir = Join-Path $env:LOCALAPPDATA "personal-pages"
$keyFile = Join-Path $keyDir "vault.key.dpapi"

if ($ClearKey) {
    if (Test-Path $keyFile) {
        Remove-Item $keyFile -Force
        Write-Host "已清除本机 DPAPI 托管口令：$keyFile" -ForegroundColor Green
    } else {
        Write-Host "未检测到已托管的口令文件。" -ForegroundColor Yellow
    }
    exit 0
}

$srcFiles = Get-ChildItem -Path "private_src" -Recurse -File -Include *.html,*.htm -ErrorAction SilentlyContinue
if (-not $srcFiles -or $srcFiles.Count -eq 0) {
    Write-Host "private_src/ 中没有找到 .html 文件，请先放入需要加密发布的网页。" -ForegroundColor Red
    exit 1
}

Write-Host "检测到 $($srcFiles.Count) 个私密页面（仅本地读取，绝不上传明文）：" -ForegroundColor Cyan
$srcFiles | ForEach-Object { Write-Host "  - $($_.Name)" }
Write-Host ""

function Read-SecurePlain([Security.SecureString]$sec) {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

$sec = $null
if (-not $ResetKey -and -not $NoSave -and (Test-Path $keyFile)) {
    Write-Host "使用本机 Windows DPAPI 托管口令（如需更换请运行 .\publish.ps1 -ResetKey）" -ForegroundColor DarkCyan
    $encText = (Get-Content -Path $keyFile -Raw).Trim()
    $sec = ConvertTo-SecureString -String $encText
    $pw1 = Read-SecurePlain $sec
} else {
    $sec1 = Read-Host -Prompt "请输入保险箱加密口令（至少 6 位，不会回显）" -AsSecureString
    $sec2 = Read-Host -Prompt "请再次输入口令确认" -AsSecureString
    $pw1 = Read-SecurePlain $sec1
    $pw2 = Read-SecurePlain $sec2
    if ($pw1 -ne $pw2) {
        $pw1 = $null; $pw2 = $null
        Write-Host "两次输入的口令不一致，已取消发布。" -ForegroundColor Red
        exit 1
    }
    $pw2 = $null
    if ($pw1.Length -lt 6) {
        $pw1 = $null
        Write-Host "口令长度至少需要 6 位，已取消发布。" -ForegroundColor Red
        exit 1
    }
    if (-not $NoSave) {
        New-Item -ItemType Directory -Path $keyDir -Force | Out-Null
        $encText = ConvertFrom-SecureString -SecureString $sec1
        Set-Content -Path $keyFile -Value $encText -Encoding Ascii -NoNewline
        Write-Host "已通过 Windows DPAPI 加密托管口令至：$keyFile（仅当前本机账户可读，不入 Git）" -ForegroundColor Green
    }
}

Write-Host "`n正在使用 PBKDF2-SHA256 (600,000 次) + AES-256-GCM 加密..." -ForegroundColor Yellow
$pw1 | node "scripts/encrypt.mjs"
$pw1 = $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "加密失败，已中止推送。" -ForegroundColor Red
    exit 1
}

# Safety guard: ensure private_src is NEVER tracked by Git
$tracked = git ls-files private_src
if ($tracked) {
    Write-Host "安全中断：检测到 private_src/ 中存在被 Git 追踪的文件，请立即移除！" -ForegroundColor Red
    exit 1
}

git add docs/ .gitignore README.md scripts/ publish.ps1
$status = git status --porcelain
if (-not $status) {
    Write-Host "没有需要提交的变更。" -ForegroundColor Green
    exit 0
}

$count = $srcFiles.Count
git commit -m "Update encrypted vault ($count pages)"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

git push origin main
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n发布成功！约 30-60 秒后可访问：" -ForegroundColor Green
Write-Host "  https://cocobronie2333-dot.github.io/personal-pages/" -ForegroundColor Cyan
