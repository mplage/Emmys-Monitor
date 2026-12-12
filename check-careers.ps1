# Checks whether each careers link still leads to a live page. Changes nothing.
# Run it monthly, then update config/careers.json by hand.
#   LIVE     the posting or page is there
#   GONE     the employer has removed it: mark it Closed or delete it
#   BY HAND  the site would not answer a script: open the link yourself
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$text = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'config/careers.json'), [Text.Encoding]::UTF8)
$seen = @{}
foreach ($e in ($text | ConvertFrom-Json).entries) {
    if (-not $seen.ContainsKey($e.url)) {
        $state = 'BY HAND'; $extra = ''
        $u = [uri]$e.url
        $s = $u.AbsolutePath.Trim('/').Split('/')
        # Workday pages load their content from a public address, which says if a posting exists.
        $api = $null
        if ($u.Host -like '*.myworkdayjobs.com') { $api = "https://$($u.Host)/wday/cxs/$($u.Host.Split('.')[0])/$($s[0])/$(($s[1..($s.Count - 1)]) -join '/')" }
        elseif ($u.Host -like '*.myworkdaysite.com') { $api = "https://$($u.Host)/wday/cxs/$($s[1])/$($s[2])/$(($s[3..($s.Count - 1)]) -join '/')" }
        try {
            if ($api) {
                $j = (Invoke-RestMethod $api -TimeoutSec 20 -ErrorAction Stop).jobPostingInfo
                $state = if ($j.title) { 'LIVE' } else { 'GONE' }
                if ($j.endDate) { $extra = "posting ends $($j.endDate)" }
            }
            else {
                $r = Invoke-WebRequest $e.url -UseBasicParsing -TimeoutSec 20 -UserAgent 'Mozilla/5.0' -ErrorAction Stop
                $state = 'LIVE'
            }
        }
        catch {
            $code = 0
            if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
            if ($code -eq 404 -or $code -eq 410) { $state = 'GONE' }
        }
        $seen[$e.url] = "$state|$extra"
        Start-Sleep -Milliseconds 300
    }
    $p = $seen[$e.url].Split('|')
    '{0,-8} {1} / {2} {3}' -f $p[0], $e.firm, $e.title, $(if ($p[1]) { "($($p[1]))" })
}
