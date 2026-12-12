# FRED API (free key). Used for credit spreads. The key is read from the FRED_API_KEY
# environment variable and is never written to disk or to the site.

function Get-FredSeries {
    param([string]$Symbol)
    $key = $env:FRED_API_KEY
    if ([string]::IsNullOrWhiteSpace($key)) { throw 'Needs a free FRED API key' }
    $start = (Get-Date).AddYears(-5).ToString('yyyy-MM-dd')
    $u = "https://api.stlouisfed.org/fred/series/observations?series_id=$Symbol&api_key=$key&file_type=json&observation_start=$start"
    try { $j = Invoke-RestMethod -Uri $u -TimeoutSec 30 -ErrorAction Stop }
    catch { throw 'FRED request failed' }   # the original error can contain the key
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $out = foreach ($o in $j.observations) {
        # FRED marks missing days with "." and quotes these spreads in percent.
        $v = if ($o.value -eq '.') { $null } else { [math]::Round([double]::Parse($o.value, $inv) * 100, 2) }
        [pscustomobject]@{ d = $o.date; v = $v }
    }
    return , @($out)
}
