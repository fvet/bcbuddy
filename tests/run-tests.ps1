<#
    Runs every check in each installed browser, Chrome and Edge:

    - the test pages, headless;
    - tests/e2e.mjs, the docked panel in a normal tab and in an app window
      (an installed web app, PWA). Needs Node 22 or newer.

    Usage:  powershell -ExecutionPolicy Bypass -File tests\run-tests.ps1

    CHROME_PATH and EDGE_PATH point at a browser that is somewhere else.
#>

$ErrorActionPreference = 'Stop'

function Find-Browser([string]$variable, [string[]]$candidates, [string[]]$names) {
    # Explicit choice wins: on a build agent the browser is rarely where we
    # expect it here, and then you want to point at it without editing this
    # script.
    $chosen = [Environment]::GetEnvironmentVariable($variable)
    if ($chosen) {
        if (Test-Path $chosen) { return $chosen }
        throw "$variable points to nothing: $chosen"
    }

    $found = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($found) { return $found }

    # If the fixed list fails, what is on PATH counts. That covers both a
    # different install folder and a non-Windows agent.
    foreach ($name in $names) {
        $command = Get-Command $name -ErrorAction SilentlyContinue
        if ($command) { return $command.Source }
    }
    return $null
}

$browsers = [ordered]@{
    Chrome = Find-Browser 'CHROME_PATH' @(
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") @('chrome', 'google-chrome', 'chromium')
    Edge   = Find-Browser 'EDGE_PATH' @(
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") @('msedge')
}
if (-not ($browsers.Values | Where-Object { $_ })) {
    throw 'No Chrome or Edge found. Set CHROME_PATH or EDGE_PATH to the executable.'
}

$testDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $testDir
$work = Join-Path $env:TEMP 'bcbuddy-tests'
if (-not (Test-Path $work)) { New-Item -ItemType Directory -Path $work | Out-Null }

# Which languages exist. A page cannot list a directory, so the folder names go
# along in the URL: that way a folder with a name the Web Store rejects reaches
# the checks instead of being quietly skipped.
$locales = (Get-ChildItem (Join-Path $root '_locales') -Directory |
    Select-Object -ExpandProperty Name | Sort-Object) -join ','
if (-not $locales) { throw 'No language folders under _locales.' }

$suites = @('test-core.html', 'test-options.html', 'test-stylemarks.html')
$totalFailed = 0

$node = Get-Command node -ErrorAction SilentlyContinue
# e2e.mjs talks to the browser over Node's own WebSocket.
$canDrive = $false
if ($node) {
    & $node.Source -e "process.exit(typeof WebSocket === 'function' ? 0 : 1)"
    $canDrive = $LASTEXITCODE -eq 0
}

foreach ($name in $browsers.Keys) {
$browser = $browsers[$name]
if (-not $browser) {
    Write-Host "`n$name  NOT TESTED (not installed)" -ForegroundColor Yellow
    continue
}
Write-Host "`n== $name ==" -ForegroundColor Cyan

foreach ($suite in $suites) {
    $url = 'file:///' + ((Join-Path $testDir $suite) -replace '\\', '/') + '?locales=' + $locales
    $dumpFile = Join-Path $work ($suite + '.txt')

    # A fixed window: headless Chrome's default size differs per machine, and a
    # layout check that passes at 1280 pixels here failed at 800 on CI.
    # Virtual time, so the waits cost nothing real; the options suite needs
    # about 21 s of it, and a budget it outgrows leaves it on "running...".
    & $browser --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files `
        --window-size=800,600 `
        --user-data-dir="$work\profile-$name" --virtual-time-budget=40000 --dump-dom $url |
        Out-File -FilePath $dumpFile -Encoding utf8

    $dom = Get-Content $dumpFile -Raw
    $start = $dom.IndexOf('id="results"')
    if ($start -lt 0) { Write-Host "$suite : NO RESULTS" -ForegroundColor Red; $totalFailed++; continue }

    $end = $dom.IndexOf('</div>', $start)
    $body = $dom.Substring($start + 13, $end - $start - 13)
    $lines = $body -split "`n"

    $failed = $lines | Where-Object { $_ -match '^FAIL' }
    $notes = $lines | Where-Object { $_ -match '^NOTE' }
    $total = ($lines | Where-Object { $_ -match 'TOTAL' }) -join ''

    # No TOTAL means the suite never finished — a script error part-way leaves
    # the results element on "running...". Without this the suite reports OK
    # simply because it produced no FAIL lines.
    if (-not $total) {
        Write-Host "$suite : DID NOT COMPLETE (no TOTAL; check for a script error)" -ForegroundColor Red
        $totalFailed++
        continue
    }

    if ($failed) {
        Write-Host "$suite" -ForegroundColor Red
        $body -split "`n" | Where-Object { $_ -match '^FAIL|expected:|got:|^\s{8}' } | ForEach-Object { Write-Host "  $_" }
        $totalFailed += $failed.Count
    } else {
        Write-Host "$suite  OK" -ForegroundColor Green
    }
    # Notes fail nothing, so they only help if they are printed either way.
    if ($notes) { $notes | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray } }
    Write-Host "  $total"
}

# The docked panel, loaded as an extension: in a tab and in an app window.
if (-not $canDrive) {
    Write-Host 'e2e (tab and app window)  SKIPPED (needs node 22 or newer on PATH)' -ForegroundColor Yellow
} else {
    $report = & $node.Source (Join-Path $testDir 'e2e.mjs') $browser
    if ($LASTEXITCODE -eq 0) {
        Write-Host 'e2e (tab and app window)  OK' -ForegroundColor Green
    } else {
        Write-Host 'e2e (tab and app window)' -ForegroundColor Red
        $totalFailed++
    }
    $report | ForEach-Object { Write-Host "  $_" }
}
}

# The keyboard shortcuts panel's built-in lists against Microsoft's article.
# This one goes online, so trouble reaching GitHub or Learn (exit 2) is
# printed and fails nothing; a key or link that is gone (exit 1) fails.
if (-not $node) {
    Write-Host 'shortcut docs  SKIPPED (no node on PATH)' -ForegroundColor Yellow
} else {
    $report = & $node.Source (Join-Path $root 'tools\check-shortcut-docs.mjs')
    $code = $LASTEXITCODE
    $text = $report | ForEach-Object { "$_" } | Where-Object { $_ -and $_ -notmatch '^## ' }
    if ($code -eq 0) {
        Write-Host 'shortcut docs  OK' -ForegroundColor Green
        $text | ForEach-Object { Write-Host "  $_" }
    } elseif ($code -eq 2) {
        Write-Host 'shortcut docs  NOT CHECKED (offline?)' -ForegroundColor Yellow
        $text | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }
    } else {
        Write-Host 'shortcut docs' -ForegroundColor Red
        $text | ForEach-Object { Write-Host "  $_" }
        $totalFailed++
    }
}

if ($totalFailed -gt 0) {
    Write-Host "`n$totalFailed check(s) failed." -ForegroundColor Red
    exit 1
}
Write-Host "`nAll passed." -ForegroundColor Green
