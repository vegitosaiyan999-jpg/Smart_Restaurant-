#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Safely resets the PostgreSQL 'postgres' administrator password on Windows.

.DESCRIPTION
  Run as Administrator. Addresses the five remaining review issues:

    1. MANUAL SELECTION - a manually chosen instance is NOT auto-authorised. The
       script independently re-verifies its service, executable, data directory
       and listening port, and stops if verification fails.
    2. FIRST-MATCH CHECK - Get-EffectiveAuth now evaluates database and username
       matching and uses proper PostgreSQL CIDR address matching (not substring),
       so it reports the auth PostgreSQL would actually apply.
    3. PORT DETECTION - the effective port accounts for configuration includes
       and later overrides (last setting wins), and the listening check uses the
       actual postgres server processes rather than the service ProcessId.
    4. BACKUP - the backup filename includes millisecond precision and a
       uniqueness loop, so an existing backup is never overwritten.
    5. ACL CHECK - the icacls exit code is checked, inherited permissions are
       confirmed removed, the current user's access is confirmed, and broad
       "other user" groups are confirmed excluded.

  Preserves all existing databases and data, keeps the original pg_hba.conf
  backup byte-for-byte, does not leave the script's temporary trust enabled, and
  never prints passwords.
#>

$ErrorActionPreference = 'Stop'

# ============================================================================
# Helpers
# ============================================================================
function Get-PgHbaRules {
    param([string]$Path)
    $rules = @()
    foreach ($line in (Get-Content $Path)) {
        $t = $line.Trim()
        if ($t -eq '' -or $t.StartsWith('#')) { continue }
        if ($t.Contains('#')) { $t = ($t -replace '#.*$', '').Trim() }
        $p = $t -split '\s+'
        if ($p.Count -lt 3) { continue }
        $r = [pscustomobject]@{ Type=$p[0]; Database=$p[1]; User=$p[2]; Address=$null; Auth=$null }
        if ($r.Type -like 'host*') {
            if ($p.Count -ge 5) { $r.Address = $p[3]; $r.Auth = $p[4] }
            elseif ($p.Count -eq 4) { $r.Auth = $p[3] }
        }
        else { $r.Auth = $p[3] }
        $rules += $r
    }
    return $rules
}

function Wait-PgReady {
    param([string]$PgIsReady, [int]$Port, [int]$TimeoutSec = 90)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        & $PgIsReady -h localhost -p $Port -q 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) { return $true }
        Start-Sleep -Seconds 2
    }
    return $false
}

# Proper PostgreSQL CIDR membership test (ISSUE 2).
function Test-IpInCidr {
    param([string]$IpStr, [string]$CidrStr)
    try {
        $ip = [System.Net.IPAddress]::Parse($IpStr)
        $parts = $CidrStr -split '/'
        $net = [System.Net.IPAddress]::Parse($parts[0])
        $prefix = if ($parts.Count -gt 1) { [int]$parts[1] }
                  else { if ($ip.AddressFamily -eq 'InterNetwork') { 32 } else { 128 } }
        if ($ip.AddressFamily -ne $net.AddressFamily) { return $false }
        $ipB = $ip.GetAddressBytes(); $netB = $net.GetAddressBytes()
        $bits = $ipB.Length * 8
        if ($prefix -gt $bits) { return $false }
        for ($i = 0; $i -lt $prefix; $i++) {
            $byte = [Math]::Floor($i / 8); $bit = 7 - ($i % 8)
            if ((($ipB[$byte] -shr $bit) -band 1) -ne ((($netB[$byte] -shr $bit) -band 1))) { return $false }
        }
        return $true
    }
    catch { return $false }
}

function Test-DbMatch { param($RuleDb, $ConnDb)
    if ($RuleDb -eq 'all' -or $RuleDb -eq $ConnDb) { return $true } return $false }
function Test-UserMatch { param($RuleUser, $ConnUser)
    if ($RuleUser -eq 'all' -or $RuleUser -eq $ConnUser -or
        $RuleUser -in @('sameuser','samerole','samegroup')) { return $true } return $false }

# First-match effective auth for a representative localhost connection (ISSUE 2).
function Get-EffectiveAuth {
    param($RuleList, [string]$ConnType, [string]$ConnAddress,
          [string]$ConnDb = 'postgres', [string]$ConnUser = 'postgres')
    foreach ($r in $RuleList) {
        $typeMatch = ($ConnType -eq 'local' -and $r.Type -eq 'local') -or
                     ($ConnType -eq 'host' -and $r.Type -like 'host*')
        if (-not $typeMatch) { continue }
        if (-not (Test-DbMatch $r.Database $ConnDb)) { continue }
        if (-not (Test-UserMatch $r.User $ConnUser)) { continue }
        if ($ConnType -eq 'host') {
            if (-not $r.Address) { continue }
            if (-not (Test-IpInCidr $ConnAddress $r.Address)) { continue }
        }
        return $r.Auth
    }
    return $null
}

# Effective listening ports from the actual postgres SERVER processes (ISSUE 3).
function Get-PgListeningPorts {
    $ports = @()
    foreach ($p in (Get-Process -Name postgres -ErrorAction SilentlyContinue)) {
        $conns = Get-NetTCPConnection -OwningProcess $p.Id -State Listen -ErrorAction SilentlyContinue
        foreach ($c in $conns) { $ports += [int]$c.LocalPort }
    }
    return @($ports | Select-Object -Unique)
}

# Effective port from postgresql.conf, accounting for includes + later overrides (ISSUE 3).
function Get-EffectivePgPort {
    param([string]$DataDir)
    $port = $null
    $files = @()
    $conf = Join-Path $DataDir 'postgresql.conf'
    if (Test-Path $conf) { $files += $conf }
    if (Test-Path $conf) {
        foreach ($line in (Get-Content $conf)) {
            $t = $line.Trim()
            if ($t -match '^\s*include(_dir|_file)?\s*=\s*''?([^''#]+)''?') {
                $inc = $Matches[2].Trim().TrimEnd("'")
                if (-not [System.IO.Path]::IsPathRooted($inc)) { $inc = Join-Path $DataDir $inc }
                if (Test-Path $inc -PathType Container) {
                    $files += @(Get-ChildItem $inc -Filter *.conf -File | ForEach-Object { $_.FullName })
                }
                elseif (Test-Path $inc) { $files += $inc }
            }
        }
    }
    foreach ($f in $files) {
        foreach ($line in (Get-Content $f)) {
            if ($line -match '^\s*port\s*=\s*''?(\d+)''?') { $port = [int]$Matches[1] }  # last wins
        }
    }
    if (-not $port) { $port = 5432 }
    return $port
}

# Independent instance verification (ISSUE 1).
function Test-PgInstance {
    param($Exe, $DataDir, $Port)
    $exeOk = ($Exe -and (Test-Path $Exe) -and $Exe -match 'pg_ctl|postgres|postgresql')
    $dataOk = ($DataDir -and (Test-Path $DataDir) -and
        (Test-Path (Join-Path $DataDir 'PG_VERSION')) -and
        (Test-Path (Join-Path $DataDir 'pg_hba.conf')) -and
        (Test-Path (Join-Path $DataDir 'postgresql.conf')))
    $pgPorts = Get-PgListeningPorts
    $listeningOk = ($Port -and ($pgPorts -contains $Port))
    $verified = ($exeOk -and $dataOk -and $listeningOk -and ($Port -eq 5432))
    return [pscustomobject]@{ ExeOk=$exeOk; DataDirOk=$dataOk; ListeningOk=$listeningOk; Port=$Port; Verified=$verified }
}

# ============================================================================
# STEP 1 - DISCOVER + VERIFY the PostgreSQL service (ISSUE 1, 3)
# ============================================================================
$pgServices = @(Get-CimInstance Win32_Service |
    Where-Object { $_.Name -match 'postgres' -or $_.DisplayName -match 'postgres' })
if ($pgServices.Count -eq 0) { throw 'No PostgreSQL Windows service was found.' }

$candidates = @()
foreach ($s in $pgServices) {
    $pathName = [string]$s.PathName
    $dataDir = $null; $exe = $null
    if ($pathName -match '-D\s+"([^"]+)"') { $dataDir = $Matches[1] }
    if ($pathName -match '^"([^"]+)"')     { $exe     = $Matches[1] }
    $binDir = if ($exe) { Split-Path $exe -Parent }
              elseif ($dataDir) { Join-Path (Split-Path $dataDir -Parent) 'bin' }
              else { $null }
    $port = Get-EffectivePgPort $dataDir
    $candidates += [pscustomobject]@{
        Service=$s; Name=$s.Name; Exe=$exe; BinDir=$binDir; DataDir=$dataDir; Port=$port
        Verification = (Test-PgInstance $exe $dataDir $port)
    }
}

$onTarget = @($candidates | Where-Object { $_.Verification.Verified })
$selected = $null
if ($onTarget.Count -eq 1) {
    $selected = $onTarget[0]
    Write-Host "[OK] Verified instance for localhost:5432 -> $($selected.Name) (port $($selected.Port), listening confirmed)"
}
elseif ($onTarget.Count -gt 1) {
    Write-Host 'Multiple verified PostgreSQL instances serve port 5432. Select the correct one:'
    for ($i = 0; $i -lt $onTarget.Count; $i++) {
        Write-Host ("  [{0}] {1}  |  exe: {2}  |  data: {3}" -f $i, $onTarget[$i].Name, $onTarget[$i].Exe, $onTarget[$i].DataDir)
    }
    $choice = Read-Host 'Enter the number of the instance to use'
    $idx = 0
    if ([int]::TryParse($choice, [ref]$idx) -and $idx -ge 0 -and $idx -lt $onTarget.Count) { $selected = $onTarget[$idx] }
    else { throw 'Invalid selection.' }
}
else {
    # No instance auto-verified -> manual selection, but STILL require independent verification.
    Write-Host 'No instance auto-verified for localhost:5432. Discovered services:'
    for ($i = 0; $i -lt $candidates.Count; $i++) {
        $c = $candidates[$i]; $v = $c.Verification
        Write-Host ("  [{0}] {1}  |  exe-ok: {2}  |  data-ok: {3}  |  port: {4}  |  listening: {5}" -f `
            $i, $c.Name, $v.ExeOk, $v.DataDirOk, $v.Port, $v.ListeningOk)
    }
    $choice = Read-Host 'Enter the number of the instance to use (or press Enter to abort)'
    if ([string]::IsNullOrWhiteSpace($choice)) { throw 'No selection made - aborting.' }
    $idx = 0
    if (-not ([int]::TryParse($choice, [ref]$idx) -and $idx -ge 0 -and $idx -lt $candidates.Count)) { throw 'Invalid manual selection.' }
    $selected = $candidates[$idx]
    # Independently re-verify the manually selected instance (do not auto-authorise).
    $recheck = Test-PgInstance $selected.Exe $selected.DataDir $selected.Port
    if (-not $recheck.Verified) {
        throw ("Manually selected instance '$($selected.Name)' failed independent verification " +
               "(exe: $($recheck.ExeOk), data: $($recheck.DataDirOk), listening: $($recheck.ListeningOk), port: $($recheck.Port)). " +
               "Fix the instance or choose one that verifies against localhost:5432.")
    }
    Write-Host "[OK] Manually selected instance independently verified: $($selected.Name)."
}

$svcName  = $selected.Name
$dataDir  = $selected.DataDir
$binDir   = $selected.BinDir
$hbaPath  = Join-Path $dataDir 'pg_hba.conf'
$psql     = Join-Path $binDir 'psql.exe'
$pgIsReady= Join-Path $binDir 'pg_isready.exe'
$pgCtl    = Join-Path $binDir 'pg_ctl.exe'
$port     = $selected.Port

if (-not (Test-Path $hbaPath)) { throw "pg_hba.conf not found at $hbaPath" }
if (-not (Test-Path $psql))    { throw "psql.exe not found at $psql" }

$pgVersion = 'unknown'
if (Test-Path $pgCtl) { try { $pgVersion = (& $pgCtl --version 2>&1 | Select-Object -First 1) } catch { } }
if ($pgVersion -eq 'unknown') {
    $pgv = Join-Path $dataDir 'PG_VERSION'
    if (Test-Path $pgv) { $pgVersion = "PostgreSQL $((Get-Content $pgv -Raw).Trim())" }
}

$projectRoot = Split-Path $PSScriptRoot -Parent

# ============================================================================
# STEP 2 - READ ORIGINAL BYTES + INSPECT RULES (read-only validation) (ISSUE 2)
# ============================================================================
$originalBytes = [System.IO.File]::ReadAllBytes($hbaPath)

$rules = Get-PgHbaRules -Path $hbaPath
$required = @(
    @{ Type='local'; Database='all'; Address=$null },
    @{ Type='host';  Database='all'; Address='127.0.0.1/32' },
    @{ Type='host';  Database='all'; Address='::1/128' }
)
$missing = @()
foreach ($req in $required) {
    $found = $rules | Where-Object {
        $_.Type -eq $req.Type -and $_.Database -eq $req.Database -and
        ($null -eq $req.Address -or $_.Address -eq $req.Address)
    }
    if (-not $found) { $missing += $req }
}
if ($missing.Count -gt 0) {
    $desc = $missing | ForEach-Object { "$($_.Type) $($_.Database) $(if ($_.Address) { $_.Address })" }
    throw ("Required localhost pg_hba.conf rules are missing and were NOT silently inserted. " +
           "Add them manually (without reordering): " + ($desc -join '; ') + ". " +
           "PostgreSQL uses first-match, so place new rules before more restrictive ones.")
}
Write-Host '[OK] Required localhost rules present (local/all, host/all/127.0.0.1/32, host/all/::1/128).'

# ============================================================================
# STEP 3 - MODIFICATION + RESET inside ONE try/finally (restoration unconditional)
# ============================================================================
# Unique backup name: millisecond precision + uniqueness loop (ISSUE 4 - never overwrite).
$ts         = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backupPath = "$hbaPath.bak-$ts"
$n = 1
while (Test-Path $backupPath) { $backupPath = "$hbaPath.bak-$ts-$n"; $n++ }

$credDir            = Join-Path $env:LOCALAPPDATA 'SmartRestaurantOS'
$credFile           = Join-Path $credDir 'postgres-credentials.txt'
$password           = $null
$resetSucceeded     = $false
$restoreSucceeded   = $false
$credCreatedThisRun = $false

try {
    # 3a. Backup the ORIGINAL bytes BEFORE any modification, then verify.
    [System.IO.File]::WriteAllBytes($backupPath, $originalBytes)
    if ((Get-FileHash $backupPath).Hash -ne (Get-FileHash $hbaPath).Hash) {
        throw 'Backup verification failed: backup hash does not match the original pg_hba.conf.'
    }
    Write-Host "[OK] Backup created and hash-verified before any change: $backupPath"

    # 3b. Establish TEMPORARY localhost-only trust by modifying EXISTING rules in
    #     place (no insert, no reorder). Write as UTF-8 (never UTF-16).
    $hbaText = [System.IO.File]::ReadAllText($hbaPath)
    $hbaText = $hbaText -replace '(?m)^(local\s+all\s+all\s+)\S+', '$1trust'
    $hbaText = $hbaText -replace '(?m)^(host\s+all\s+all\s+127\.0\.0\.1/32\s+)\S+', '$1trust'
    $hbaText = $hbaText -replace '(?m)^(host\s+all\s+all\s+::1/128\s+)\S+', '$1trust'
    [System.IO.File]::WriteAllText($hbaPath, $hbaText, (New-Object System.Text.UTF8Encoding($false)))

    # 3c. Verify temporary config + first-match behaviour (proper DB/user/CIDR).
    $tempRead = [System.IO.File]::ReadAllText($hbaPath)
    if ([string]::IsNullOrWhiteSpace($tempRead)) { throw 'Temporary pg_hba.conf is empty or invalid.' }
    $tempRules = Get-PgHbaRules -Path $hbaPath
    $effLocal = Get-EffectiveAuth $tempRules 'local' $null
    $effV4    = Get-EffectiveAuth $tempRules 'host' '127.0.0.1'
    $effV6    = Get-EffectiveAuth $tempRules 'host' '::1'
    if ($effLocal -ne 'trust' -or $effV4 -ne 'trust' -or $effV6 -ne 'trust') {
        throw ("Temporary localhost-only trust cannot be established without reordering rules. " +
               "Effective auth - local: $effLocal, 127.0.0.1: $effV4, ::1: $effV6. " +
               "Manually ensure the first-match rule for each localhost connection uses 'trust'.")
    }
    $networkTrust = $tempRules | Where-Object { $_.Type -like 'host*' -and $_.Auth -eq 'trust' -and
        $_.Address -and -not (Test-IpInCidr '127.0.0.1' $_.Address) -and -not (Test-IpInCidr '::1' $_.Address) }
    if ($networkTrust) { throw 'Network-wide trust authentication detected - only localhost-only trust is allowed.' }
    Write-Host '[OK] Temporary localhost-only trust established in place (first-match verified; no insert/reorder).'

    # 3d. Restart the correct service + wait for readiness.
    Restart-Service -Name $svcName
    if (-not (Wait-PgReady $pgIsReady $port)) { throw 'PostgreSQL did not become ready after restart.' }

    # 3e. Generate a cryptographically secure password (never printed).
    $rng      = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
    $raw      = New-Object byte[] 24
    $rng.GetBytes($raw)
    $password = -join ($raw | ForEach-Object { $alphabet[[int]$_ % $alphabet.Length] })

    # 3f. Credentials: never overwrite an existing file without approval (ISSUE 4 prior).
    if (-not (Test-Path $credDir)) { New-Item -ItemType Directory -Path $credDir -Force | Out-Null }
    if (Test-Path $credFile) {
        $answer = Read-Host "Credentials file already exists at $credFile. Overwrite? (Y/N)"
        if ($answer -notmatch '^[Yy]') {
            $credFile = Join-Path $credDir "postgres-credentials-$ts.txt"
            Write-Host "[INFO] Keeping existing credentials file; writing new one to $credFile"
        }
    }
    [System.IO.File]::WriteAllText($credFile, "PostgreSQL 'postgres' password: $password", (New-Object System.Text.UTF8Encoding($false)))
    $credCreatedThisRun = $true

    # Restrictive ACL: check exit code, remove broad groups, verify exclusions (ISSUE 5).
    & icacls $credFile /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(F)" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "icacls failed (exit code $LASTEXITCODE)." }
    $broadGroups = @('Everyone', 'BUILTIN\Users', 'BUILTIN\Guests')
    $acl = Get-Acl $credFile
    foreach ($g in $broadGroups) {
        if ($acl.Access | Where-Object { $_.IdentityReference.ToString() -eq $g }) {
            & icacls $credFile /remove $g 2>&1 | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "icacls /remove failed for '$g' (exit code $LASTEXITCODE)." }
        }
    }
    $acl = Get-Acl $credFile
    if ($acl.Access | Where-Object { $_.IsInherited }) { throw 'Inherited permissions were not removed from the credentials file.' }
    if (-not ($acl.Access | Where-Object { $_.IdentityReference.ToString() -match [regex]::Escape($env:USERNAME) })) {
        throw 'Current user has no access entry on the credentials file.'
    }
    $broadLeft = $acl.Access | Where-Object { $broadGroups -contains $_.IdentityReference.ToString() }
    if ($broadLeft) { throw 'Broad "other user" groups still have access to the credentials file.' }
    $credFull = (Resolve-Path $credFile).Path
    $projFull = (Resolve-Path $projectRoot).Path
    if ($credFull.StartsWith($projFull)) { throw 'Credentials file is inside the Git repository - it must be stored outside Git.' }
    Write-Host "[OK] Credentials stored outside Git with restrictive ACL (exit code 0, no inherited ACEs, broad groups excluded): $credFile"

    # 3g. Set the password via psql - password NOT in command-line args.
    $env:PGPASSWORD = $password
    $sql = "ALTER USER postgres WITH PASSWORD '$password';"
    $sql | & $psql -U postgres -h localhost -p $port -d postgres -v ON_ERROR_STOP=1 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Failed to set the postgres password via psql.' }

    $resetSucceeded = $true
    Write-Host '[OK] postgres administrator password has been reset.'
}
catch {
    Write-Host "[ERROR] Password reset step failed: $($_.Exception.Message)"
    if ($credCreatedThisRun -and (Test-Path $credFile)) {
        Remove-Item $credFile -Force -ErrorAction SilentlyContinue
        Write-Host '[INFO] Removed the newly generated credentials file because the reset failed.'
    }
}
finally {
    # UNCONDITIONAL restoration of the exact original bytes, caught independently.
    try {
        if ($originalBytes) { [System.IO.File]::WriteAllBytes($hbaPath, $originalBytes) }
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        if ((Get-FileHash $hbaPath).Hash -eq (Get-FileHash $backupPath).Hash) {
            $restoredText = [System.IO.File]::ReadAllText($hbaPath)
            if (-not [string]::IsNullOrWhiteSpace($restoredText)) {
                $restoreSucceeded = $true
                Write-Host '[OK] pg_hba.conf restored byte-for-byte (verified against backup).'
            }
            else { Write-Host '[ERROR] Restored pg_hba.conf is not valid configuration text.' }
        }
        else { Write-Host '[ERROR] Restored pg_hba.conf does not match the verified backup.' }
    }
    catch {
        Write-Host "[ERROR] Restoration failed: $($_.Exception.Message)"
        Write-Host '[INFO] Manual recovery: copy the backup back over pg_hba.conf, then restart the service:'
        Write-Host "       Copy-Item '$backupPath' '$hbaPath' -Force"
        Write-Host "       Restart-Service '$svcName'"
    }
}

# ============================================================================
# STEP 4 - Restart service to apply the restored configuration
# ============================================================================
$restartOk = $true
try {
    Restart-Service -Name $svcName
    if (-not (Wait-PgReady $pgIsReady $port)) { throw 'PostgreSQL did not become ready after the final restart.' }
}
catch {
    Write-Host "[ERROR] Service restart failed: $($_.Exception.Message)"
    Write-Host "[INFO] Manual recovery: Restart-Service '$svcName'"
    $restartOk = $false
}

# ============================================================================
# STEP 5 - FINAL VERIFICATION + distinguish reset vs restoration success
# ============================================================================
$svcState = (Get-Service $svcName).Status
$hbaOk = $restoreSucceeded
$authOk = $false; $dbOk = $false; $verifyUncertain = $false
if ($resetSucceeded -and $password) {
    try {
        $env:PGPASSWORD = $password
        $v = & $psql -U postgres -h localhost -p $port -d postgres -t -A -c "SELECT 'auth-ok' FROM pg_database WHERE datname = 'postgres';" 2>&1
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        if ($LASTEXITCODE -eq 0 -and $v -match 'auth-ok') { $authOk = $true; $dbOk = $true }
        else { $verifyUncertain = $true }
    }
    catch { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue; $verifyUncertain = $true }
}
$credOk = (Test-Path $credFile)

Write-Host ''
Write-Host '================ FINAL VERIFICATION ================'
Write-Host ("1. PostgreSQL service running:         {0}" -f $(if ($svcState -eq 'Running') {'YES'} else {"NO ($svcState)"}))
Write-Host ("2. pg_hba.conf restored byte-for-byte: {0}" -f $(if ($hbaOk) {'YES'} else {'NO'}))
Write-Host ("3. Password auth on localhost:5432:    {0}" -f $(if ($authOk) {'YES'} else {'NO'}))
Write-Host ("4. postgres maintenance DB accessible: {0}" -f $(if ($dbOk) {'YES'} else {'NO'}))
Write-Host ("5. Password securely stored:           {0}" -f $(if ($credOk) {'YES'} else {'NO'}))
Write-Host '===================================================='
Write-Host ''
Write-Host "Service:       $svcName"
Write-Host "Version:       $pgVersion"
Write-Host "Data dir:      $dataDir"
Write-Host "Backup:        $backupPath"
Write-Host "Credentials:   $credFile"
Write-Host ''
Write-Host "Password-reset success:     $(if ($resetSucceeded) {'YES'} else {'NO'})"
Write-Host "Config-restoration success: $(if ($restoreSucceeded) {'YES'} else {'NO'})"
if ($resetSucceeded -and $verifyUncertain) {
    Write-Host '[NOTE] Password was reset, but final verification was uncertain. The credential is retained securely.'
}
if ($resetSucceeded -and $authOk) {
    Write-Host "pgAdmin:  Host=localhost  Port=$port  Username=postgres  Password=(see credentials file)"
}
elseif (-not $resetSucceeded) {
    Write-Host 'The password reset did NOT complete successfully. Review the errors above.'
    Write-Host 'Manual recovery: restore pg_hba.conf from the backup if needed, then re-run this script.'
}