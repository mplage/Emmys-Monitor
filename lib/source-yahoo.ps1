# Yahoo Finance chart endpoint (unofficial, no key).
# To switch to a licensed provider, replace this function and keep its output:
# an array of objects with .d (yyyy-MM-dd) and .v (number or null).

function ConvertFrom-YahooChart {
    param($Json)
    $r = $Json.chart.result[0]
    $ts = @($r.timestamp)
    $close = @($r.indicators.quote[0].close)
    $epoch = [datetime]'1970-01-01'
    $off = [double]$r.meta.gmtoffset
    $live = [double]$r.meta.regularMarketTime
    for ($i = 0; $i -lt $ts.Count; $i++) {
        # Daily bars are stamped at the local session start. The offset supplied is today's, so
        # bars from the other half of the year are an hour out. For midnight-stamped bars (FX,
        # futures) that would land on the previous day, so nudge them by two hours.
        $t = [double]$ts[$i] + $off
        if ([double]$ts[$i] -ne $live) { $t += 7200 }
        $v = $close[$i]
        [pscustomobject]@{
            d = $epoch.AddSeconds($t).ToString('yyyy-MM-dd')
            v = if ($null -eq $v) { $null } else { [math]::Round([double]$v, 5) }
        }
    }
}

function ConvertFrom-YahooFx {
    # Yahoo's daily FX "close" is really the price at the START of the London day (checked against a
    # year of hourly data: 2-8 bp from the start of day, 12-33 bp from the end). Used as is, every
    # move lands a day late. So each day's close is taken from the next session's open, and the
    # latest day uses the live quote.
    param($Json)
    $r = $Json.chart.result[0]
    $bars = @(ConvertFrom-YahooChart $Json)
    $open = @($r.indicators.quote[0].open)
    $days = New-Object Collections.ArrayList
    for ($i = 0; $i -lt $bars.Count; $i++) {
        $dow = ([datetime]::ParseExact($bars[$i].d, 'yyyy-MM-dd', $null)).DayOfWeek
        if ($dow -eq 'Saturday' -or $dow -eq 'Sunday' -or $null -eq $open[$i]) { continue }
        if ($days.Count -gt 0 -and $days[$days.Count - 1].d -eq $bars[$i].d) { continue }
        [void]$days.Add([pscustomobject]@{ d = $bars[$i].d; open = [double]$open[$i] })
    }
    for ($i = 0; $i -lt $days.Count; $i++) {
        $v = if ($i -lt $days.Count - 1) { $days[$i + 1].open } else { [double]$r.meta.regularMarketPrice }
        [pscustomobject]@{ d = $days[$i].d; v = [math]::Round($v, 5) }
    }
}

function Get-YahooSeries {
    # Returns .points, plus .active for futures when Yahoo quotes a later contract than the daily series.
    param([string]$Symbol)
    $u = "https://query1.finance.yahoo.com/v8/finance/chart/$([uri]::EscapeDataString($Symbol))?range=5y&interval=1d"
    $j = Invoke-RestMethod -Uri $u -UserAgent 'Mozilla/5.0' -TimeoutSec 25 -ErrorAction Stop
    if ($null -eq $j.chart.result) { throw "No data returned for $Symbol" }
    $fx = $Symbol.EndsWith('=X')
    $points = if ($fx) { @(ConvertFrom-YahooFx $j) } else { @(ConvertFrom-YahooChart $j) }
    $active = $null
    if ($Symbol.EndsWith('=F')) {
        # Near expiry the daily series follows the expiring front month while the quote has moved on.
        # Keep the series (its changes are like for like) and report the other contract separately.
        $m = $j.chart.result[0].meta
        $last = @($points | Where-Object { $null -ne $_.v })[-1]
        if ($last -and [math]::Abs([double]$m.regularMarketPrice / $last.v - 1) -gt 0.001) {
            $active = [pscustomobject]@{ name = [string]$m.shortName; price = [double]$m.regularMarketPrice }
        }
    }
    return [pscustomobject]@{ points = $points; active = $active }
}