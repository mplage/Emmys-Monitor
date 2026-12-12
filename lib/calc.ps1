# Calculations. A series is an array of objects with .d (yyyy-MM-dd) and .v (double),
# oldest first, with no missing values.

function ConvertTo-CleanSeries {
    # Drops nulls, weekend bars (unless allowed) and duplicate dates (last one wins), then sorts.
    param($Points, [bool]$Weekends = $false)
    $map = @{}
    foreach ($p in $Points) {
        if ($null -eq $p.v) { continue }
        if (-not $Weekends) {
            $dow = ([datetime]::ParseExact($p.d, 'yyyy-MM-dd', $null)).DayOfWeek
            if ($dow -eq 'Saturday' -or $dow -eq 'Sunday') { continue }
        }
        $map[$p.d] = [double]$p.v
    }
    $out = foreach ($k in ($map.Keys | Sort-Object)) { [pscustomobject]@{ d = $k; v = $map[$k] } }
    return , @($out)
}

function Get-PointOnOrBefore {
    param($Series, [string]$Date)
    for ($i = $Series.Count - 1; $i -ge 0; $i--) {
        if ([string]::CompareOrdinal($Series[$i].d, $Date) -le 0) { return $Series[$i] }
    }
    return $null
}

function Get-Change {
    # price  -> percent change
    # points -> difference in points
    # yield  -> difference in basis points (the series is in percent)
    # bp     -> difference in basis points (the series is already in basis points)
    param($Now, $Then, [string]$Unit)
    if ($null -eq $Now -or $null -eq $Then) { return $null }
    switch ($Unit) {
        'price'  { if ($Then -eq 0) { return $null }; return [math]::Round(($Now / $Then - 1) * 100, 4) }
        'yield'  { return [math]::Round(($Now - $Then) * 100, 2) }
        default  { return [math]::Round($Now - $Then, 4) }
    }
}

function Get-Summary {
    # Day = prior session. 5 days = 5 sessions back. 30 and 90 days = calendar days back,
    # using the last close on or before that date.
    param($Series, [string]$Unit)
    $n = $Series.Count
    if ($n -eq 0) { return $null }
    $last = $Series[$n - 1]
    $asOf = [datetime]::ParseExact($last.d, 'yyyy-MM-dd', $null)
    $p1 = if ($n -ge 2) { $Series[$n - 2] } else { $null }
    $p5 = if ($n -ge 6) { $Series[$n - 6] } else { $null }
    $p30 = Get-PointOnOrBefore $Series $asOf.AddDays(-30).ToString('yyyy-MM-dd')
    $p90 = Get-PointOnOrBefore $Series $asOf.AddDays(-90).ToString('yyyy-MM-dd')
    $start = $asOf.AddDays(-90).ToString('yyyy-MM-dd')
    $spark = @($Series | Where-Object { [string]::CompareOrdinal($_.d, $start) -ge 0 } | ForEach-Object { $_.v })
    return [pscustomobject]@{
        asOf = $last.d
        last = $last.v
        d1   = if ($p1) { Get-Change $last.v $p1.v $Unit } else { $null }
        d5   = if ($p5) { Get-Change $last.v $p5.v $Unit } else { $null }
        d30  = if ($p30) { Get-Change $last.v $p30.v $Unit } else { $null }
        d90  = if ($p90) { Get-Change $last.v $p90.v $Unit } else { $null }
        refs = @($(if ($p1) { $p1.d }), $(if ($p5) { $p5.d }), $(if ($p30) { $p30.d }), $(if ($p90) { $p90.d }))
        spark = $spark
    }
}
