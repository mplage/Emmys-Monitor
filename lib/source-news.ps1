# WSJ and FT public RSS feeds. Only the headline, time and link are kept.

$script:AllowedHosts = @{ WSJ = '(^|\.)wsj\.com$'; FT = '(^|\.)ft\.com$' }

function Get-FeedItems {
    param($Feed)
    $r = Invoke-WebRequest -Uri $Feed.url -UseBasicParsing -UserAgent 'Mozilla/5.0' -TimeoutSec 25 -ErrorAction Stop
    $ms = New-Object IO.MemoryStream
    $r.RawContentStream.Position = 0
    $r.RawContentStream.CopyTo($ms)
    $text = [Text.Encoding]::UTF8.GetString($ms.ToArray()).TrimStart([char]0xFEFF)
    $xml = New-Object Xml.XmlDocument
    $xml.XmlResolver = $null
    $xml.LoadXml($text)
    $out = foreach ($i in $xml.SelectNodes('//channel/item')) {
        $title = [Net.WebUtility]::HtmlDecode($i.SelectSingleNode('title').InnerText).Trim()
        $link = $i.SelectSingleNode('link').InnerText.Trim()
        $uri = $null
        if (-not $title -or -not [uri]::TryCreate($link, 'Absolute', [ref]$uri)) { continue }
        if ($uri.Scheme -ne 'https' -or $uri.Host -notmatch $script:AllowedHosts[$Feed.source]) { continue }
        $dt = [DateTimeOffset]::MinValue
        $raw = $i.SelectSingleNode('pubDate')
        if (-not $raw -or -not [DateTimeOffset]::TryParse($raw.InnerText, [Globalization.CultureInfo]::InvariantCulture, 'None', [ref]$dt)) { continue }
        [pscustomobject]@{
            source = $Feed.source
            topics = @($Feed.topic)
            title  = $title
            url    = $uri.GetLeftPart('Path')
            time   = $dt.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
        }
    }
    return , @($out)
}

function Merge-Headlines {
    # One entry per article, carrying every topic it appeared under.
    param($Items)
    $seen = @{}
    foreach ($i in $Items) {
        $key = "$($i.source)|$($i.title.ToLowerInvariant())"
        if ($seen.ContainsKey($key)) {
            $seen[$key].topics = @(@($seen[$key].topics) + @($i.topics) | Sort-Object -Unique)
        }
        else { $seen[$key] = $i }
    }
    return , @($seen.Values | Sort-Object time -Descending)
}
