# Static file server for this folder.
#   .\serve.ps1            -> http://localhost:8090/
#   .\serve.ps1 -Port 9000
param([int]$Port = 8090)

$root = $PSScriptRoot
$prefix = "http://localhost:$Port/"

$mime = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".csv"  = "text/csv; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Host "Serving $root at $prefix"

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
      $requestPath = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)

      # Folder URLs: redirect "/folder" -> "/folder/" so relative links work, then serve index.html.
      $relative = $requestPath.TrimStart("/").Replace("/", [IO.Path]::DirectorySeparatorChar)
      $file = [IO.Path]::GetFullPath((Join-Path $root $relative))
      if (Test-Path -LiteralPath $file -PathType Container) {
        if (-not $requestPath.EndsWith("/")) {
          $context.Response.Redirect($context.Request.Url.AbsolutePath + "/")
          continue
        }
        $file = Join-Path $file "index.html"
      }

      if (-not $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
        $context.Response.StatusCode = 404
        $bytes = [Text.Encoding]::UTF8.GetBytes("Not found")
      } else {
        $bytes = [IO.File]::ReadAllBytes($file)
        $ext = [IO.Path]::GetExtension($file).ToLowerInvariant()
        if ($mime.ContainsKey($ext)) { $context.Response.ContentType = $mime[$ext] }
        $context.Response.StatusCode = 200
      }

      $context.Response.ContentLength64 = $bytes.Length
      if ($context.Request.HttpMethod -ne "HEAD") {
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    } catch {
      Write-Warning "$($context.Request.HttpMethod) $($context.Request.Url): $($_.Exception.Message)"
    } finally {
      $context.Response.Close()
    }
  }
} finally {
  $listener.Stop()
}
