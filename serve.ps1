# Serves the site folder to this computer only, for previewing: http://localhost:8123
param([int]$Port = 8123, [string]$Root = (Join-Path $PSScriptRoot 'site'))
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8' }
$base = [IO.Path]::GetFullPath($Root)
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Serving $base at http://localhost:$Port/ (Ctrl+C to stop)"
try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        try {
            $rel = [uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
            if ($rel -eq '') { $rel = 'index.html' }
            $file = [IO.Path]::GetFullPath((Join-Path $base $rel))
            if ($file.StartsWith($base + [IO.Path]::DirectorySeparatorChar) -and (Test-Path $file -PathType Leaf)) {
                $bytes = [IO.File]::ReadAllBytes($file)
                $type = $types[[IO.Path]::GetExtension($file)]
                if ($type) { $ctx.Response.ContentType = $type }
                $ctx.Response.Headers.Add('Cache-Control', 'no-store')
                $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
            }
            else { $ctx.Response.StatusCode = 404 }
        }
        catch { Write-Host $_.Exception.Message }
        finally { try { $ctx.Response.Close() } catch { } }
    }
}
finally { $listener.Stop() }
