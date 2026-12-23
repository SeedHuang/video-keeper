# 下载并校验 ffprobe / ffmpeg 到 tools/bin/win-x64/
#
# 默认走「固定版本 zip + 官方 .sha256 校验」：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/bin/fetch-ffprobe.ps1
# 也可只校验一个已知哈希（用于验证失败路径）：
#   ... -ExpectedSha256 0000000000000000000000000000000000000000000000000000000000000000
# 离线或内网可先复制本机已有的二进制：
#   ... -FromLocal "C:\path\to\ffprobe.exe"
#
# 产物不入仓库（.gitignore 已忽略 tools/bin/）；失败时不留下半成品。

[CmdletBinding()]
param(
  [string]$Dest = '',
  [string]$Version = '9.0.2',
  [string]$BaseUrl = 'https://www.gyan.dev/ffmpeg/builds/packages',
  [string]$ExpectedSha256 = '',
  [string]$FromLocal = ''
)

$ErrorActionPreference = 'Stop'

# $PSScriptRoot 在某些调用方式下为空，逐级回退
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } elseif ($PSCommandPath) { Split-Path -Parent $PSCommandPath } else { (Get-Location).Path }
if (-not $Dest) { $Dest = Join-Path $ScriptDir 'win-x64' }

function Fail([string]$Message) {
  [Console]::Error.WriteLine($Message)
  exit 1
}

New-Item -ItemType Directory -Force -Path $Dest | Out-Null

if ($FromLocal) {
  if (-not (Test-Path -LiteralPath $FromLocal)) { Fail "找不到源文件：$FromLocal" }
  $leaf = Split-Path -Leaf $FromLocal
  $target = Join-Path $Dest $leaf
  Copy-Item -LiteralPath $FromLocal -Destination $target -Force
  $hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLower()
  "copied $leaf"
  "sha256 $hash"
  exit 0
}

$zipName = "ffmpeg-$Version-essentials_build.zip"
$zipUrl = "$BaseUrl/$zipName"
$shaUrl = "$zipUrl.sha256"
$tmpZip = Join-Path $Dest "$zipName.part"
$unzipDir = Join-Path $Dest '_unzip'

try {
  if (-not $ExpectedSha256) {
    $ExpectedSha256 = ((Invoke-WebRequest -Uri $shaUrl -UseBasicParsing -TimeoutSec 60).Content -split '\s+')[0]
  }
  $ExpectedSha256 = $ExpectedSha256.Trim().ToLower()

  Invoke-WebRequest -Uri $zipUrl -OutFile $tmpZip -UseBasicParsing -TimeoutSec 1800
  $actual = (Get-FileHash -LiteralPath $tmpZip -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $ExpectedSha256) {
    Fail "SHA-256 校验失败：期望 $ExpectedSha256，实际 $actual"
  }

  Expand-Archive -LiteralPath $tmpZip -DestinationPath $unzipDir -Force
  $probe = Get-ChildItem -Path $unzipDir -Recurse -Filter ffprobe.exe | Select-Object -First 1
  if (-not $probe) { Fail '压缩包里没有 ffprobe.exe' }
  Copy-Item -LiteralPath $probe.FullName -Destination (Join-Path $Dest 'ffprobe.exe') -Force

  $ffmpeg = Get-ChildItem -Path $unzipDir -Recurse -Filter ffmpeg.exe | Select-Object -First 1
  if ($ffmpeg) {
    Copy-Item -LiteralPath $ffmpeg.FullName -Destination (Join-Path $Dest 'ffmpeg.exe') -Force
  }

  "ffprobe $Version -> $Dest"
  "sha256 $actual"
}
finally {
  if (Test-Path -LiteralPath $tmpZip) { Remove-Item -LiteralPath $tmpZip -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $unzipDir) { Remove-Item -LiteralPath $unzipDir -Recurse -Force -ErrorAction SilentlyContinue }
}
