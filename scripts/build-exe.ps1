$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$iconPath = Join-Path $PSScriptRoot "StudyPlanner.ico"
$csPath = Join-Path $PSScriptRoot "StudyPlannerLauncher.cs"
$htmlPath = Join-Path $root "StudyPlanner.html"
$desktopExe = Join-Path ([Environment]::GetFolderPath('Desktop')) "StudyPlanner.exe"
$repoExe = Join-Path $root "StudyPlanner.exe"

Add-Type -AssemblyName System.Drawing

# Render a crisp 64x64 StudyPlanner icon and save as multi-compatible ICO
$bmp = New-Object System.Drawing.Bitmap 64, 64
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point 0, 0),
    (New-Object System.Drawing.Point 64, 64),
    [System.Drawing.ColorTranslator]::FromHtml("#3B5BDB"),
    [System.Drawing.ColorTranslator]::FromHtml("#5C7CFA")
)
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 16
$path.AddArc(2, 2, $r, $r, 180, 90)
$path.AddArc(62 - $r, 2, $r, $r, 270, 90)
$path.AddArc(62 - $r, 62 - $r, $r, $r, 0, 90)
$path.AddArc(2, 62 - $r, $r, $r, 90, 90)
$path.CloseFigure()
$g.FillPath($bgBrush, $path)

$cardBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(245, 255, 255, 255))
$cardPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$cr = 8
$cardPath.AddArc(13, 14, $cr, $cr, 180, 90)
$cardPath.AddArc(51 - $cr, 14, $cr, $cr, 270, 90)
$cardPath.AddArc(51 - $cr, 50 - $cr, $cr, $cr, 0, 90)
$cardPath.AddArc(13, 50 - $cr, $cr, $cr, 90, 90)
$cardPath.CloseFigure()
$g.FillPath($cardBrush, $cardPath)

$pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml("#12B886"), 5.2)
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.DrawLines($pen, @(
    (New-Object System.Drawing.PointF 21, 33),
    (New-Object System.Drawing.PointF 29, 41),
    (New-Object System.Drawing.PointF 43, 25)
))

$g.Dispose()

$pngStream = New-Object System.IO.MemoryStream
$bmp.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $pngStream.ToArray()

$fs = [System.IO.File]::Create($iconPath)
$bw = New-Object System.IO.BinaryWriter $fs
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]1)
$bw.Write([Byte]64)
$bw.Write([Byte]64)
$bw.Write([Byte]0)
$bw.Write([Byte]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]32)
$bw.Write([UInt32]$pngBytes.Length)
$bw.Write([UInt32]22)
$bw.Write($pngBytes)
$bw.Close()
$fs.Close()
$bmp.Dispose()

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /optimize+ /win32icon:"$iconPath" /resource:"$htmlPath",StudyPlanner.html /out:"$desktopExe" "$csPath"
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }

Copy-Item -Path $desktopExe -Destination $repoExe -Force
Write-Output "Built: $desktopExe ($( (Get-Item $desktopExe).Length ) bytes)"
