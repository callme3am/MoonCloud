# Builds MoonCloud.exe using only what ships with Windows.
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot 'src'
$out = Join-Path $PSScriptRoot 'MoonCloud.exe'

# WebView2Loader.dll: take the Microsoft-signed copy from Windows once
$loader = Join-Path $src 'WebView2Loader.dll'
if (-not (Test-Path $loader)) { Copy-Item "$env:WINDIR\ShellExperiences\WebView2Loader.dll" $loader }
if ((Get-AuthenticodeSignature $loader).Status -ne 'Valid') { throw 'WebView2Loader.dll signature is not valid' }

# Icon: a glass crescent moon, drawn once at 1024 px and scaled to every icon size
$ico = Join-Path $src 'app.ico'
if (-not (Test-Path $ico)) {
    Add-Type -AssemblyName System.Drawing
    function New-Color($a, $r, $g, $b) { [Drawing.Color]::FromArgb($a, $r, $g, $b) }
    function New-Gradient($x1, $y1, $x2, $y2, $c1, $c2) { New-Object Drawing.Drawing2D.LinearGradientBrush (New-Object Drawing.PointF $x1, $y1), (New-Object Drawing.PointF $x2, $y2), $c1, $c2 }
    # Crescent = circle (cx,cy,r) minus circle (dx,dy,q), as one closed outline
    function New-Crescent($cx, $cy, $r, $dx, $dy, $q) {
        $d = [Math]::Sqrt(($dx - $cx) * ($dx - $cx) + ($dy - $cy) * ($dy - $cy))
        $dir = [Math]::Atan2($dy - $cy, $dx - $cx) * 180 / [Math]::PI
        $a = [Math]::Acos(($d * $d + $r * $r - $q * $q) / (2 * $d * $r)) * 180 / [Math]::PI
        $b = [Math]::Acos(($d * $d + $q * $q - $r * $r) / (2 * $d * $q)) * 180 / [Math]::PI
        $p = New-Object Drawing.Drawing2D.GraphicsPath
        $p.AddArc([single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r), [single]($dir + $a), [single](360 - 2 * $a))
        $p.AddArc([single]($dx - $q), [single]($dy - $q), [single](2 * $q), [single](2 * $q), [single]($dir + 180 + $b), [single](-2 * $b))
        $p.CloseFigure()
        , $p
    }
    $master = New-Object Drawing.Bitmap 1024, 1024
    $g = [Drawing.Graphics]::FromImage($master)
    $g.SmoothingMode = 'AntiAlias'
    $moon = New-Crescent 490 530 430 690 390 350
    foreach ($w in 70, 50, 30) { $pen = New-Object Drawing.Pen (New-Color 26 70 215 230), $w; $pen.LineJoin = 'Round'; $g.DrawPath($pen, $moon) }
    $g.FillPath((New-Gradient 60 100 900 980 (New-Color 245 205 246 250) (New-Color 235 24 128 150)), $moon)
    $g.SetClip($moon)
    # inner depth: a darker belly and a soft highlight along the outer edge
    $g.FillEllipse((New-Gradient 200 500 800 1000 (New-Color 0 10 60 80) (New-Color 120 6 46 66)), 160, 420, 760, 620)
    foreach ($k in 0..11) { $pen = New-Object Drawing.Pen (New-Color 17 255 255 255), (150 - 12 * $k); $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $g.DrawArc($pen, 90, 130, 800, 800, 150, 115) }
    $pen = New-Object Drawing.Pen (New-Color 215 255 255 255), 34; $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $g.DrawArc($pen, 130, 170, 720, 720, 172, 52)
    $g.ResetClip()
    $pen = New-Object Drawing.Pen (New-Gradient 100 100 850 950 (New-Color 255 255 255 255) (New-Color 170 120 230 240)), 14
    $pen.LineJoin = 'Round'
    $g.DrawPath($pen, $moon)
    $g.Dispose()

    $images = foreach ($s in 16, 20, 24, 32, 48, 64, 128, 256) {
        # halve step by step so small sizes stay smooth
        $cur = $master
        $n = 1024
        while ($n / 2 -ge $s) {
            $n = $n / 2
            $next = New-Object Drawing.Bitmap ([int]$n), ([int]$n)
            $h = [Drawing.Graphics]::FromImage($next); $h.InterpolationMode = 'HighQualityBicubic'; $h.PixelOffsetMode = 'HighQuality'
            $h.DrawImage($cur, 0, 0, [int]$n, [int]$n); $h.Dispose(); $cur = $next
        }
        if ($n -ne $s) {
            $next = New-Object Drawing.Bitmap $s, $s
            $h = [Drawing.Graphics]::FromImage($next); $h.InterpolationMode = 'HighQualityBicubic'; $h.PixelOffsetMode = 'HighQuality'
            $h.DrawImage($cur, 0, 0, $s, $s); $h.Dispose(); $cur = $next
        }
        $ms = New-Object IO.MemoryStream
        if ($s -eq 256) { $cur.Save($ms, [Drawing.Imaging.ImageFormat]::Png) }
        else {
            $w = New-Object IO.BinaryWriter $ms
            $w.Write([uint32]40); $w.Write([int32]$s); $w.Write([int32](2 * $s)); $w.Write([uint16]1); $w.Write([uint16]32)
            foreach ($z in 1..6) { $w.Write([uint32]0) }
            for ($y = $s - 1; $y -ge 0; $y--) { for ($x = 0; $x -lt $s; $x++) { $w.Write([int32]$cur.GetPixel($x, $y).ToArgb()) } }
            $w.Write((New-Object byte[] ([int]([Math]::Ceiling($s / 32) * 4 * $s))))
            $w.Flush()
        }
        [pscustomobject]@{ Size = $s; Data = $ms.ToArray() }
    }
    $w = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$images.Count)
    $offset = 6 + 16 * $images.Count
    foreach ($i in $images) {
        $w.Write([byte]($i.Size % 256)); $w.Write([byte]($i.Size % 256)); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32)
        $w.Write([uint32]$i.Data.Length); $w.Write([uint32]$offset); $offset += $i.Data.Length
    }
    foreach ($i in $images) { $w.Write([byte[]]$i.Data) }
    $w.Close()
}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 `
    "/out:$out" "/win32icon:$ico" "/win32manifest:$src\app.manifest" `
    "/resource:$src\inject.js,inject.js" "/resource:$src\hotkeys.ini,hotkeys.ini" "/resource:$loader,WebView2Loader.dll" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll "$src\Program.cs"
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
Get-Item $out | Select-Object FullName, Length
