# Offline tests for the calculations. Run: ./tests/run-tests.ps1
$ErrorActionPreference = 'Stop'
$lib = Join-Path (Split-Path $PSScriptRoot) 'lib'
foreach ($f in 'calc', 'source-yahoo', 'source-treasury', 'source-news') { . (Join-Path $lib "$f.ps1") }
$script:pass = 0; $script:fail = 0
function Test-Equal($Name, $Got, $Want) {
    if ("$Got" -eq "$Want") { $script:pass++; Write-Host "ok    $Name" }
    else { $script:fail++; Write-Host "FAIL  $Name - got '$Got', wanted '$Want'" }
}
function New-Point($d, $v) { [pscustomobject]@{ d = $d; v = $v } }
function Get-Epoch($s) { [long]([datetime]::SpecifyKind([datetime]$s, 'Utc') - [datetime]'1970-01-01').TotalSeconds }

# Holiday: Thursday 26 November 2026 has no bar, so Friday compares with Wednesday.
$s = ConvertTo-CleanSeries @((New-Point '2026-11-25' 100), (New-Point '2026-11-27' 102))
$r = Get-Summary $s 'price'
Test-Equal 'holiday: day change uses the prior session' $r.d1 2
Test-Equal 'holiday: reference date is Wednesday' $r.refs[0] '2026-11-25'

# Missing value: skipped, never treated as zero.
$s = ConvertTo-CleanSeries @((New-Point '2026-12-08' 50), (New-Point '2026-12-09' $null), (New-Point '2026-12-10' 55))
$r = Get-Summary $s 'price'
Test-Equal 'null: dropped from the series' $s.Count 2
Test-Equal 'null: change spans the gap' $r.d1 10
Test-Equal 'short history: 5-day change is empty' ($null -eq $r.d5) $true
Test-Equal 'short history: 90-day change is empty' ($null -eq $r.d90) $true

# Weekend bars are dropped, except for instruments that trade at weekends.
$pts = @((New-Point '2026-12-11' 1), (New-Point '2026-12-12' 2))
Test-Equal 'weekend bar dropped' (ConvertTo-CleanSeries $pts).Count 1
Test-Equal 'weekend bar kept for bitcoin' (ConvertTo-CleanSeries $pts $true).Count 2

# Units.
Test-Equal 'yield: 4.93 to 4.88 is -5 bp' (Get-Change 4.88 4.93 'yield') (-5)
Test-Equal 'spread already in bp: 15 to 14 is -1' (Get-Change 14 15 'bp') (-1)
Test-Equal 'VIX: change in points' (Get-Change 23.25 26.23 'points') (-2.98)

# Calendar lookback lands on the last close on or before the date.
$s = ConvertTo-CleanSeries @((New-Point '2026-11-10' 10), (New-Point '2026-11-12' 99), (New-Point '2026-12-11' 11))
Test-Equal '30 days: uses the close before a gap' (Get-Summary $s 'price').refs[2] '2026-11-10'

# Treasury: spreads are in bp and a blank maturity gives no value.
$rows = @([pscustomobject]@{ iso = '2026-12-11'; '10 Yr' = '4.88'; '2 Yr' = '4.74' }, [pscustomobject]@{ iso = '2026-12-12'; '10 Yr' = '4.90'; '2 Yr' = '' })
$t = Get-TreasurySeries $rows '10 Yr-2 Yr'
Test-Equal '2s10s in basis points' $t[0].v 14
Test-Equal 'blank maturity gives no value' ($null -eq $t[1].v) $true

# Futures: a midnight New York bar keeps its own date in both winter and summer.
$fut = [pscustomobject]@{ chart = [pscustomobject]@{ result = @([pscustomobject]@{
    meta = [pscustomobject]@{ gmtoffset = -18000; regularMarketTime = 0; regularMarketPrice = 1 }
    timestamp = @((Get-Epoch '2026-07-21 04:00'), (Get-Epoch '2026-12-11 05:00'))
    indicators = [pscustomobject]@{ quote = @([pscustomobject]@{ close = @(70.0, 77.2); open = @(70.0, 77.2) }) } }) } }
$b = @(ConvertFrom-YahooChart $fut)
Test-Equal 'futures: summer bar date' $b[0].d '2026-07-21'
Test-Equal 'futures: winter bar date' $b[1].d '2026-12-11'

# FX: each day's close is the next session's open, and the last day uses the live quote.
$live = Get-Epoch '2026-12-12 16:04'
$fx = [pscustomobject]@{ chart = [pscustomobject]@{ result = @([pscustomobject]@{
    meta = [pscustomobject]@{ gmtoffset = 0; regularMarketTime = $live; regularMarketPrice = 1.0791 }
    timestamp = @((Get-Epoch '2026-12-10 00:00'), (Get-Epoch '2026-12-11 00:00'), $live)
    indicators = [pscustomobject]@{ quote = @([pscustomobject]@{ close = @(1.0892, 1.0762, 1.0791); open = @(1.0890, 1.0767, 1.0791) }) } }) } }
$b = @(ConvertFrom-YahooFx $fx)
Test-Equal 'FX: weekend quote does not add a day' $b.Count 2
Test-Equal 'FX: Thursday close is the Friday open' $b[0].v 1.0767
Test-Equal 'FX: Friday close is the live quote' $b[1].v 1.0791

# Headlines: the same article in two feeds becomes one entry with both topics.
$n = Merge-Headlines @(
    [pscustomobject]@{ source = 'FT'; topics = @('Markets'); title = 'Same story'; url = 'a'; time = '2026-12-11T10:00:00Z' },
    [pscustomobject]@{ source = 'FT'; topics = @('Economy'); title = 'Same story'; url = 'a'; time = '2026-12-11T10:00:00Z' })
Test-Equal 'headlines: duplicates merged' $n.Count 1
Test-Equal 'headlines: both topics kept' ($n[0].topics -join ',') 'Economy,Markets'

Write-Host "`n$script:pass passed, $script:fail failed"
if ($script:fail) { exit 1 }
