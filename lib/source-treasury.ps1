# US Treasury daily par yield curve (official, end of day, no key).

function Get-TreasuryYear {
    param([int]$Year)
    $u = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/$Year/all?type=daily_treasury_yield_curve&field_tdr_date_value=$Year&page&_format=csv"
    $r = Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 45 -ErrorAction Stop
    $c = $r.Content
    if ($c -is [byte[]]) { $c = [Text.Encoding]::UTF8.GetString($c) }
    $rows = @($c | ConvertFrom-Csv)
    if ($rows.Count -eq 0 -or -not $rows[0].Date) { throw "Treasury returned no rows for $Year" }
    return , $rows
}

function Get-TreasuryRows {
    # Past years never change, so they are cached on disk and fetched once.
    param([string]$CacheDir, [int]$Years = 6)
    $all = @()
    $now = (Get-Date).Year
    for ($y = $now - $Years + 1; $y -le $now; $y++) {
        $file = Join-Path $CacheDir "treasury-$y.csv"
        # Last year's file is refetched in January in case it was cached before year end.
        $final = ($y -lt $now) -and -not ($y -eq $now - 1 -and (Get-Date).Month -eq 1)
        if ($final -and (Test-Path $file)) { $rows = @(Import-Csv $file) }
        else {
            try { $rows = Get-TreasuryYear $y }
            catch {
                # The first business day of January may not be published yet.
                if ($y -eq $now -and (Get-Date).Month -eq 1 -and (Get-Date).Day -le 5) { continue }
                throw
            }
            if ($final) { $rows | Export-Csv $file -NoTypeInformation -Encoding utf8 }
        }
        $all += $rows
    }
    $inv = [Globalization.CultureInfo]::InvariantCulture
    foreach ($r in $all) {
        $r | Add-Member -NotePropertyName iso -NotePropertyValue ([datetime]::Parse($r.Date, $inv).ToString('yyyy-MM-dd')) -Force
    }
    return , @($all | Sort-Object iso)
}

function ConvertTo-Yield { param($Text) if ([string]::IsNullOrWhiteSpace($Text) -or $Text -eq 'N/A') { $null } else { [double]::Parse($Text, [Globalization.CultureInfo]::InvariantCulture) } }

function Get-TreasurySeries {
    # Symbol is a column name ("10 Yr") or a difference of two columns ("10 Yr-2 Yr", in basis points).
    param($Rows, [string]$Symbol)
    $parts = $Symbol.Split('-')
    $out = foreach ($r in $Rows) {
        $a = ConvertTo-Yield $r.($parts[0])
        if ($parts.Count -eq 1) { $v = $a }
        else {
            $b = ConvertTo-Yield $r.($parts[1])
            $v = if ($null -eq $a -or $null -eq $b) { $null } else { [math]::Round(($a - $b) * 100, 2) }
        }
        [pscustomobject]@{ d = $r.iso; v = $v }
    }
    return , @($out)
}
