# Converts tools/icon.svg to media/icon.png (256 x 256, transparent) with headless Edge
$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$svg = Join-Path $PSScriptRoot 'icon.svg'
$png = Join-Path $root 'media\icon.png'
$profileDir = Join-Path $env:TEMP 'sot-icon-edge'

New-Item -ItemType Directory -Force (Split-Path $png) | Out-Null

# Own profile, otherwise a running Edge takes over the call and ignores --screenshot
$arguments = @(
    '--headless=new',
    "--user-data-dir=`"$profileDir`"",
    '--disable-gpu',
    '--hide-scrollbars',
    '--default-background-color=00000000',
    '--window-size=256,256',
    "--screenshot=`"$png`"",
    ([Uri]$svg).AbsoluteUri
)

Start-Process -FilePath $edge -ArgumentList $arguments -Wait
Write-Host "Created $png"
