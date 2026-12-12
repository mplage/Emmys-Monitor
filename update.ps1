# Refreshes every data file the website reads. Runs on Windows PowerShell 5.1 and PowerShell 7.
#   ./update.ps1
#   ./update.ps1 -FailSource yahoo     (pretend a source is down: yahoo, treasury, fred or news)
#   ./update.ps1 -OutDir some/folder   (write somewhere else, used by the tests)
param([string[]]$FailSource = @(), [string]$OutDir)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$root = $PSScriptRoot
foreach ($f in 'calc', 'source-yahoo', 'source-treasury', 'source-fred', 'source-news') { . (Join-Path $root "lib/$f.ps1") }

$data = if ($OutDir) { $OutDir } else { Join-Path $root 'site/data' }
$hist = Join-Path $data 'hist'
$cache = Join-Path $root 'cache'
foreach ($d in $data, $hist, $cache) { if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force $d | Out-Null } }

$utf8 = New-Object Text.UTF8Encoding $false
$inv = [Globalization.CultureInfo]::InvariantCulture
$nowUtc = [datetime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')

function Read-Json($Path) { [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8) | ConvertFrom-Json }
function Read-DataFile($Name) {
    # Data files are "window.NAME=<json>;" so the site also works when opened from disk.
    $p = Join-Path $data "$Name.js"
    if (-not (Test-Path $p)) { return $null }
    $t = [IO.File]::ReadAllText($p, [Text.Encoding]::UTF8)
    $s = $t.Substring($t.IndexOf('=') + 1).Trim().TrimEnd(';')
    # Quoted times stay text on PowerShell 7, which would otherwise turn them into dates.
    return ($s -replace '"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)"', '"~$1"' | ConvertFrom-Json)
}
function Restore-Time($s) { if ($null -eq $s) { $null } else { ([string]$s).TrimStart('~') } }
function Write-DataFile($Name, $Object) {
    $json = ConvertTo-Json -InputObject $Object -Depth 8 -Compress
    [IO.File]::WriteAllText((Join-Path $data "$Name.js"), "window.$($Name.ToUpper())=$json;", $utf8)
}
function Write-History($Id, $Series) {
    $d = ($Series | ForEach-Object { $_.d.Replace('-', '') }) -join ','
    $v = ($Series | ForEach-Object { $_.v.ToString('R', $inv) }) -join ','
    [IO.File]::WriteAllText((Join-Path $hist "$Id.js"), "(window.HIST=window.HIST||{})['$Id']={d:[$d],v:[$v]};", $utf8)
}

$config = Read-Json (Join-Path $root 'config/instruments.json')
$problems = New-Object Collections.ArrayList
function Add-Problem($Source, $What, $Message) { [void]$problems.Add([pscustomobject]@{ source = $Source; what = $What; message = $Message }); Write-Host "  ! $Source / ${What}: $Message" }

# ---------- Markets ----------
Write-Host 'Markets'
$prev = Read-DataFile 'markets'
$prevItems = @{}
if ($prev) { foreach ($g in $prev.groups) { foreach ($i in $g.items) { $prevItems[$i.id] = $i } } }

$treasury = $null
try {
    if ($FailSource -contains 'treasury') { throw 'Simulated failure' }
    $treasury = Get-TreasuryRows $cache
}
catch { Add-Problem 'US Treasury' 'Yield curve' $_.Exception.Message }

$cut = (Get-Date).AddYears(-5).AddDays(-7).ToString('yyyy-MM-dd')
$groups = foreach ($g in $config.groups) {
    $items = foreach ($i in $g.items) {
        $rec = [ordered]@{ id = $i.id; name = $i.name; note = $i.note; sub = $i.sub; unit = $i.unit; dp = $i.dp; source = $i.source }
        try {
            if ($FailSource -contains $i.source) { throw 'Simulated failure' }
            switch ($i.source) {
                'yahoo' { $y = Get-YahooSeries $i.symbol; $raw = $y.points; $rec.active = $y.active }
                'treasury' { if ($null -eq $treasury) { throw 'Source unavailable' }; $raw = Get-TreasurySeries $treasury $i.symbol }
                'fred' { $raw = Get-FredSeries $i.symbol }
                default { throw "Unknown source $($i.source)" }
            }
            $series = ConvertTo-CleanSeries $raw ([bool]$i.weekends)
            $series = @($series | Where-Object { [string]::CompareOrdinal($_.d, $cut) -ge 0 })
            if ($series.Count -lt 2) { throw 'Too few data points' }
            $s = Get-Summary $series $i.unit
            $rec.asOf = $s.asOf; $rec.last = $s.last
            $rec.d1 = $s.d1; $rec.d5 = $s.d5; $rec.d30 = $s.d30; $rec.d90 = $s.d90
            $rec.refs = $s.refs; $rec.spark = $s.spark
            $rec.updated = $nowUtc; $rec.stale = $false
            Write-History $i.id $series
        }
        catch {
            $msg = $_.Exception.Message
            if ($i.source -ne 'treasury' -or $null -ne $treasury) { Add-Problem $i.source $i.name $msg }
            $old = $prevItems[$i.id]
            if ($old -and $null -ne $old.last) {
                foreach ($k in 'asOf', 'last', 'd1', 'd5', 'd30', 'd90', 'active') { $rec[$k] = $old.$k }
                $rec.refs = @($old.refs); $rec.spark = @($old.spark)
                $rec.updated = Restore-Time $old.updated
            }
            else { $rec.last = $null; $rec.spark = @(); $rec.reason = $msg }
            $rec.stale = $true
        }
        [pscustomobject]$rec
    }
    [pscustomobject]@{ id = $g.id; name = $g.name; items = @($items) }
}

$curve = $null
if ($treasury) {
    $latest = $treasury[$treasury.Count - 1]
    $pick = {
        param($days)
        $want = [datetime]::ParseExact($latest.iso, 'yyyy-MM-dd', $null).AddDays(-$days).ToString('yyyy-MM-dd')
        $row = @($treasury | Where-Object { [string]::CompareOrdinal($_.iso, $want) -le 0 })[-1]
        [pscustomobject]@{ label = $(if ($days) { "$days days ago" } else { 'Latest' }); date = $row.iso; values = @($config.curveTenors | ForEach-Object { ConvertTo-Yield $row.$_ }) }
    }
    $curve = [pscustomobject]@{ tenors = $config.curveTenors; stale = $false; lines = @((& $pick 0), (& $pick 30), (& $pick 90)) }
}
elseif ($prev -and $prev.curve) { $curve = $prev.curve; $curve.stale = $true }

# ---------- Headlines ----------
Write-Host 'Headlines'
$prevNews = Read-DataFile 'headlines'
$all = @(); $feeds = @()
foreach ($f in $config.feeds) {
    $st = [ordered]@{ source = $f.source; topic = $f.topic; newest = $null; updated = $null; stale = $false }
    try {
        if ($FailSource -contains 'news') { throw 'Simulated failure' }
        $items = Get-FeedItems $f
        if ($items.Count -eq 0) { throw 'Feed is empty' }
        $st.newest = ($items | Sort-Object time -Descending)[0].time
        $st.updated = $nowUtc
        $all += $items
    }
    catch {
        Add-Problem $f.source "$($f.topic) feed" $_.Exception.Message
        $st.stale = $true
        if ($prevNews) {
            $o = @($prevNews.feeds | Where-Object { $_.source -eq $f.source -and $_.topic -eq $f.topic })[0]
            if ($o) { $st.newest = Restore-Time $o.newest; $st.updated = Restore-Time $o.updated }
            foreach ($i in $prevNews.items) {
                if ($i.source -eq $f.source -and @($i.topics) -contains $f.topic) {
                    $all += [pscustomobject]@{ source = $i.source; topics = @($f.topic); title = $i.title; url = $i.url; time = (Restore-Time $i.time) }
                }
            }
        }
    }
    $feeds += [pscustomobject]$st
}
$news = Merge-Headlines $all

# ---------- Careers ----------
Write-Host 'Careers'
$careers = Read-Json (Join-Path $root 'config/careers.json')

$fail = @($problems)
Write-DataFile 'markets' ([pscustomobject]@{ generated = $nowUtc; groups = @($groups); curve = $curve; problems = $fail })
Write-DataFile 'headlines' ([pscustomobject]@{ generated = $nowUtc; feeds = $feeds; items = $news })
Write-DataFile 'careers' ([pscustomobject]@{ generated = $nowUtc; entries = @($careers.entries) })

$ok = 0; $bad = 0
foreach ($g in $groups) { foreach ($i in $g.items) { if ($i.stale) { $bad++ } else { $ok++ } } }
Write-Host "Done: $ok instruments updated, $bad not updated, $($news.Count) headlines, $(@($careers.entries).Count) career entries."
