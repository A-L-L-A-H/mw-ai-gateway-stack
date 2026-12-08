param(
  [switch]$DryRun = $true,
  [switch]$Apply
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$StackRoot = Resolve-Path (Join-Path $ScriptDir '..')
$RepoRoot = Resolve-Path (Join-Path $StackRoot '..')
$ExitCode = 0

# Read-only checks. Nothing mutates without -Apply.

# 1. API key from env var only, never printed.
$apiKey = $env:CALO_RELEASE_API_KEY
if (-not $apiKey) {
  if ($DryRun) {
    Write-Host 'WARN: CALO_RELEASE_API_KEY not set (dry-run ignores)' -ForegroundColor Yellow
  } else {
    Write-Host 'FAIL: CALO_RELEASE_API_KEY environment variable not set' -ForegroundColor Red
    $ExitCode = 1
  }
} else {
  Write-Host 'OK: CALO_RELEASE_API_KEY is set (not printed)'
}

# 2. Backup artifacts present (repo .plan/backups/).
$backupDir = Join-Path $RepoRoot '.plan\backups'
$backupOk = Test-Path $backupDir
if (-not $backupOk) {
  Write-Host "FAIL: backup artifacts missing at $backupDir" -ForegroundColor Red
  $ExitCode = 1
} else {
  Write-Host "OK: backup artifacts present at $backupDir"
}

# 3. Model count equals 12 (source of truth: catalog.ts MODEL_IDS).
$catalogTs = Join-Path $StackRoot 'packages\calo-core\src\catalog.ts'
$catalogContent = Get-Content $catalogTs -Raw
$modelBlock = [regex]::Match($catalogContent, 'MODEL_IDS\s*=\s*\[(?<ids>[\s\S]*?)\]').Groups['ids'].Value
$modelIds = [regex]::Matches($modelBlock, "'(?<id>[^']+)'") | ForEach-Object { $_.Groups['id'].Value }
$modelCount = @($modelIds).Count
if ($modelCount -ne 12) {
  Write-Host "FAIL: model count is $modelCount, expected 12" -ForegroundColor Red
  $ExitCode = 1
} else {
  Write-Host "OK: model count equals 12 ($($modelIds -join ', '))"
}

# 4. Vendor-name scan equals 0 hits (no live vendor credentials in source).
$vendorScanDirs = @(
  (Join-Path $StackRoot 'apps'),
  (Join-Path $StackRoot 'packages'),
  (Join-Path $StackRoot 'scripts')
)
$sourceFiles = Get-ChildItem -Path $vendorScanDirs -Include *.ts,*.tsx,*.js,*.mjs -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '\\node_modules\\|\\.git\\' }
$vendorHits = $sourceFiles | Select-String -Pattern 'sk-live|sk_test|sk_prod|rk_live' -ErrorAction SilentlyContinue | Where-Object { $_.Line -notmatch 'test|spec|\.test\.|example|placeholder' }
if ($vendorHits) {
  Write-Host "FAIL: vendor-name scan found $($vendorHits.Count) credential-like hits" -ForegroundColor Red
  $vendorHits | ForEach-Object { Write-Host "  $($_.FileName):$($_.LineNumber)" }
  $ExitCode = 1
} else {
  Write-Host 'OK: vendor-name scan equals 0 hits'
}

# Mutation guard: nothing destructive without explicit -Apply.
if ($Apply) {
  Write-Host 'WARN: -Apply not supported in this read-only preflight; no mutations performed' -ForegroundColor Yellow
}

Write-Host "`nRelease preflight exit code: $ExitCode"
exit $ExitCode