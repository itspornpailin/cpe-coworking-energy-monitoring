<#
Back up the dashboard database to a dated .sql file, then delete old backups.
Run from anywhere:  pwsh scripts/backup-db.ps1   (or powershell.exe -File scripts/backup-db.ps1)
Needs Docker running with the compose stack up. Exit code 0 only if the backup is complete.

  -OutDir  where backups go (default: cpe-backups in your home folder, outside the repo)
  -Keep    how many backups to keep (default 14); older backup-*.sql files in OutDir are deleted
#>
param(
    [string]$OutDir = (Join-Path $HOME 'cpe-backups'),
    [int]$Keep = 14
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$stamp = Get-Date -Format 'yyyy-MM-dd-HHmm'
$name = "backup-$stamp.sql"
$inContainer = "/tmp/$name"
$target = Join-Path $OutDir $name

function Invoke-Compose {
    # docker is a native command: $ErrorActionPreference does not catch its exit code.
    & docker compose --project-directory $root @args
    if ($LASTEXITCODE -ne 0) { throw "docker compose $($args -join ' ') failed (exit $LASTEXITCODE)" }
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# Dump inside the container, then copy out. Redirecting pg_dump output through PowerShell
# 5.1 would re-encode the file as UTF-16 and break the restore.
Invoke-Compose exec -T db pg_dump -U cpe -d cpe_coworking -f $inContainer
Invoke-Compose cp "db:$inContainer" $target
Invoke-Compose exec -T db rm -f $inContainer

# A finished pg_dump ends with this line. Anything else is a cut-off file.
$tail = Get-Content -LiteralPath $target -Tail 5 -ErrorAction Stop
if (-not ($tail -match 'PostgreSQL database dump complete')) {
    Remove-Item -LiteralPath $target -Force
    throw "Backup incomplete, file removed: $target"
}

Get-ChildItem -LiteralPath $OutDir -Filter 'backup-*.sql' |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip $Keep |
    Remove-Item -Force

$size = [math]::Round((Get-Item -LiteralPath $target).Length / 1KB)
Write-Output "OK $target ($size KB)"
