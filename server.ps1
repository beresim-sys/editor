# server.ps1 - שרת מקומי קל משקל להפעלת עורך הסצנות
$port = 8765
$prefix = "http://localhost:$port/"
$root = (Get-Location).Path

# Kill any lingering powershell process listening on port 8765 to avoid port switching
try {
    $conns = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($conns) {
        foreach ($c in $conns) {
            $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
            if ($p -and $p.Id -ne $PID -and $p.ProcessName -like "*powershell*") {
                Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 400
            }
        }
    }
} catch {}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
} catch {
    $port = 8766
    $prefix = "http://localhost:$port/"
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add($prefix)
    $listener.Start()
}

Write-Host "Editor running at: $prefix" -ForegroundColor Cyan

# Prefer launching in Google Chrome if available, matching user workflow
$chromePaths = @(
    "C:\Program Files\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$chrome = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) {
    Start-Process $chrome -ArgumentList $prefix
} else {
    Start-Process $prefix
}

while ($listener.IsListening) {
    $context = $listener.GetContext()
    $req = $context.Request
    $res = $context.Response

    # CORS headers
    $res.AddHeader("Access-Control-Allow-Origin", "*")
    $res.AddHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    $res.AddHeader("Access-Control-Allow-Headers", "Content-Type")

    if ($req.HttpMethod -eq "OPTIONS") {
        $res.StatusCode = 200
        $res.Close()
        continue
    }

    $urlPath = $req.Url.LocalPath
    if ($urlPath -eq "/" -or [string]::IsNullOrEmpty($urlPath)) {
        $urlPath = "/index.html"
    }

    # Helper function to read file bytes safely even if open in Excel
    function ReadBytesShared($filePath) {
        $fs = New-Object System.IO.FileStream($filePath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
        $ms = New-Object System.IO.MemoryStream
        $fs.CopyTo($ms)
        $fs.Dispose()
        $data = $ms.ToArray()
        $ms.Dispose()
        return $data
    }

    # API Endpoint: Serve marketing schedule Excel file directly
    if ($req.HttpMethod -eq "GET" -and $urlPath -eq "/api/marketing-excel") {
        $mktPath = Join-Path $root "טבלת תזמון שיווק הספרים לאתר המעקב.xlsx"
        $xlsx = if (Test-Path -LiteralPath $mktPath -PathType Leaf) {
            Get-Item -LiteralPath $mktPath
        } else {
            Get-ChildItem -Path $root -Filter "*שיווק*.xlsx" | Select-Object -First 1
        }
        if ($xlsx) {
            try {
                $bytes = ReadBytesShared($xlsx.FullName)
                $res.ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                $res.AddHeader("Content-Disposition", "inline; filename=`"marketing.xlsx`"")
                $res.AddHeader("Cache-Control", "no-cache, no-store, must-revalidate")
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
                $res.StatusCode = 200
                Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Served Marketing Excel file: $($xlsx.Name) ($($bytes.Length) bytes)" -ForegroundColor Green
            } catch {
                Write-Host "Error serving Marketing Excel file: $_" -ForegroundColor Red
                $res.StatusCode = 500
            }
            $res.Close()
            continue
        } else {
            $res.StatusCode = 404
            $res.Close()
            continue
        }
    }

    # API Endpoint: Serve current project scenes Excel file directly
    if ($req.HttpMethod -eq "GET" -and $urlPath -eq "/api/excel") {
        $scenesXlsxPath = Join-Path $root "סצנות לספר.xlsx"
        $xlsx = if (Test-Path -LiteralPath $scenesXlsxPath -PathType Leaf) {
            Get-Item -LiteralPath $scenesXlsxPath
        } else {
            Get-ChildItem -Path $root -Filter "*.xlsx" | Where-Object { $_.Name -notlike "*שיווק*" } | Select-Object -First 1
        }
        if ($xlsx) {
            try {
                $bytes = ReadBytesShared($xlsx.FullName)
                $res.ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                $res.AddHeader("Content-Disposition", "inline; filename=`"scenes.xlsx`"")
                $res.AddHeader("Cache-Control", "no-cache, no-store, must-revalidate")
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
                $res.StatusCode = 200
                Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Served Excel file: $($xlsx.Name) ($($bytes.Length) bytes)" -ForegroundColor Green
            } catch {
                Write-Host "Error serving Excel file: $_" -ForegroundColor Red
                $res.StatusCode = 500
            }
            $res.Close()
            continue
        }
    }

    # API Endpoint: Save full multi-book library directly to disk
    if ($req.HttpMethod -eq "POST" -and $urlPath -eq "/api/save-library") {
        try {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $body = $reader.ReadToEnd()
            if (-not [string]::IsNullOrWhiteSpace($body)) {
                $booksSavedPath = Join-Path $root "books-saved.json"
                [System.IO.File]::WriteAllText($booksSavedPath, $body, [System.Text.Encoding]::UTF8)

                # Also mirror built-in books back to their individual files for backward compatibility
                try {
                    $libObj = $body | ConvertFrom-Json
                    if ($libObj -and $libObj.books) {
                        foreach ($bk in $libObj.books) {
                            if ($bk.id -eq "toferet-hagorlot" -and $bk.scenes) {
                                $tJson = $bk.scenes | ConvertTo-Json -Depth 10
                                [System.IO.File]::WriteAllText((Join-Path $root "scenes-saved.json"), $tJson, [System.Text.Encoding]::UTF8)
                                [System.IO.File]::WriteAllText((Join-Path $root "scenes.json"), $tJson, [System.Text.Encoding]::UTF8)
                                $tJs = "// Auto-saved scenes`r`nconst DEFAULT_SCENES = $tJson;`r`n"
                                [System.IO.File]::WriteAllText((Join-Path $root "scenes-data.js"), $tJs, [System.Text.Encoding]::UTF8)
                            }
                            if ($bk.id -eq "shalom-veronica" -and $bk.scenes) {
                                $vJson = $bk.scenes | ConvertTo-Json -Depth 10
                                [System.IO.File]::WriteAllText((Join-Path $root "veronica-scenes.json"), $vJson, [System.Text.Encoding]::UTF8)
                                $vJs = "// Auto-saved Veronica scenes`r`nconst VERONICA_SCENES = $vJson;`r`n"
                                [System.IO.File]::WriteAllText((Join-Path $root "veronica-data.js"), $vJs, [System.Text.Encoding]::UTF8)
                            }
                        }
                    }
                } catch {}

                $respBytes = [System.Text.Encoding]::UTF8.GetBytes('{"success":true,"message":"Library saved to disk"}')
                $res.ContentType = "application/json; charset=utf-8"
                $res.ContentLength64 = $respBytes.Length
                $res.OutputStream.Write($respBytes, 0, $respBytes.Length)
                $res.StatusCode = 200
                Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Multi-book library permanently saved to disk!" -ForegroundColor Green
            } else {
                $res.StatusCode = 400
            }
        } catch {
            Write-Host "Error saving via /api/save-library: $_" -ForegroundColor Red
            $res.StatusCode = 500
        }
        $res.Close()
        continue
    }

    # API Endpoint: Save scenes directly to disk
    if ($req.HttpMethod -eq "POST" -and $urlPath -eq "/api/save") {
        try {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $body = $reader.ReadToEnd()
            if (-not [string]::IsNullOrWhiteSpace($body)) {
                $savedJsonPath = Join-Path $root "scenes-saved.json"
                $scenesJsonPath = Join-Path $root "scenes.json"
                $scenesDataJsPath = Join-Path $root "scenes-data.js"

                [System.IO.File]::WriteAllText($savedJsonPath, $body, [System.Text.Encoding]::UTF8)
                [System.IO.File]::WriteAllText($scenesJsonPath, $body, [System.Text.Encoding]::UTF8)

                $jsCode = "// Auto-saved scenes`nconst DEFAULT_SCENES = $body;`n"
                [System.IO.File]::WriteAllText($scenesDataJsPath, $jsCode, [System.Text.Encoding]::UTF8)

                $respBytes = [System.Text.Encoding]::UTF8.GetBytes('{"success":true,"message":"Saved to disk"}')
                $res.ContentType = "application/json; charset=utf-8"
                $res.ContentLength64 = $respBytes.Length
                $res.OutputStream.Write($respBytes, 0, $respBytes.Length)
                $res.StatusCode = 200
                Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Scenes permanently saved to disk files!" -ForegroundColor Green
            } else {
                $res.StatusCode = 400
            }
        } catch {
            Write-Host "Error saving via /api/save: $_" -ForegroundColor Red
            $res.StatusCode = 500
        }
        $res.Close()
        continue
    }

    $subPath = [System.Uri]::UnescapeDataString($urlPath.Substring(1))
    $targetFile = Join-Path $root $subPath

    if (-not (Test-Path -LiteralPath $targetFile -PathType Leaf) -and $subPath.EndsWith(".xlsx")) {
        $xlsx = Get-ChildItem -Path $root -Filter "*.xlsx" | Select-Object -First 1
        if ($xlsx) { $targetFile = $xlsx.FullName }
    }

    if (Test-Path -LiteralPath $targetFile -PathType Leaf) {
        $ext = [System.IO.Path]::GetExtension($targetFile).ToLower()
        switch ($ext) {
            ".html" { $res.ContentType = "text/html; charset=utf-8" }
            ".css"  { $res.ContentType = "text/css; charset=utf-8" }
            ".js"   { $res.ContentType = "application/javascript; charset=utf-8" }
            ".xlsx" { $res.ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
            ".json" { $res.ContentType = "application/json; charset=utf-8" }
            default { $res.ContentType = "application/octet-stream" }
        }

        try {
            $bytes = ReadBytesShared($targetFile)
            $res.AddHeader("Cache-Control", "no-cache, no-store, must-revalidate")
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.StatusCode = 200
        } catch {
            $res.StatusCode = 500
        }
    } else {
        $res.StatusCode = 404
    }
    $res.Close()
}
