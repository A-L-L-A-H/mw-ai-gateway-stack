[CmdletBinding()]
param(
    [switch]$ConfigureOnly
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $repoRoot '.env'
$examplePath = Join-Path $repoRoot '.env.example'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function New-HexSecret([int]$ByteCount) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant())
}

if (-not (Test-Path $envPath)) {
    Copy-Item $examplePath $envPath
}

$lines = [System.Collections.Generic.List[string]]::new()
(Get-Content -LiteralPath $envPath) | ForEach-Object { $lines.Add($_) }
$values = @{}
foreach ($line in $lines) {
    if ($line -match '^([A-Z][A-Z0-9_]*)=(.*)$') { $values[$Matches[1]] = $Matches[2] }
}

$required = @{
    JWT_SECRET = 32
    API_KEY_SECRET = 32
    MAGPIE_WEB_KEY = 24
    ENCRYPTION_KEY = 32
}
foreach ($entry in $required.GetEnumerator()) {
    if ([string]::IsNullOrWhiteSpace($values[$entry.Key])) {
        $secret = New-HexSecret $entry.Value
        $updated = $false
        for ($i = 0; $i -lt $lines.Count; $i++) {
            if ($lines[$i] -match ('^' + [regex]::Escape($entry.Key) + '=')) {
                $lines[$i] = $entry.Key + '=' + $secret
                $updated = $true
                break
            }
        }
        if (-not $updated) { $lines.Add($entry.Key + '=' + $secret) }
        $values[$entry.Key] = $secret
    }
}
[System.IO.File]::WriteAllLines($envPath, $lines, $utf8NoBom)
Write-Host 'Created or updated local .env. Secret values were not printed.'

if ($ConfigureOnly) {
    Write-Host 'Configuration complete. Review optional values in .env before starting services.'
    exit 0
}

Push-Location $repoRoot
try {
    & docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop is not running or is not reachable.' }

    & docker compose -f docker-compose.yml -f docker-compose.local.yml --env-file .env config -q
    if ($LASTEXITCODE -ne 0) { throw 'Compose validation failed. Review .env and Docker Compose output.' }

    & docker compose -f docker-compose.yml -f docker-compose.local.yml --env-file .env up --build -d
    if ($LASTEXITCODE -ne 0) { throw 'CALO services failed to start. Inspect Docker Compose logs.' }

    Write-Host ''
    Write-Host 'CALO is starting locally:'
    Write-Host '  Studio:  http://localhost:8080'
    Write-Host '  API:     http://localhost:4000'
    Write-Host '  API docs: http://localhost:4000/docs'
    Write-Host 'The local ports are bound to 127.0.0.1 only.'
    Write-Host 'Payments need a provider integration; do not use pending invoices for real payments.'
}
finally {
    Pop-Location
}
