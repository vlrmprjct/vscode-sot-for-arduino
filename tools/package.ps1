# Builds sot-for-arduino-<version>.vsix without npm and vsce: a VSIX is a zip file with a manifest.
# Usage: node tools/package.js (passes the readme with absolute links as -Readme)
param([string]$Readme)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = Split-Path $PSScriptRoot -Parent
$pkg = Get-Content (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$nls = Get-Content (Join-Path $root 'package.nls.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$out = Join-Path $root "$($pkg.name)-$($pkg.version).vsix"
$text = { param($v) if ($v -match '^%(.+)%$') { $nls.($Matches[1]) } else { $v } }
$xml = { param($v) [Security.SecurityElement]::Escape($v) }
$displayName = & $text $pkg.displayName
$description = & $text $pkg.description
$categories = $pkg.categories -join ','
$tags = $pkg.keywords -join ','

$contentTypes = @'
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".txt" ContentType="text/plain"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
'@

$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($pkg.name)" Version="$($pkg.version)" Publisher="$($pkg.publisher)"/>
    <DisplayName>$(& $xml $displayName)</DisplayName>
    <Description xml:space="preserve">$(& $xml $description)</Description>
    <Tags>$(& $xml $tags)</Tags>
    <Categories>$(& $xml $categories)</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Icon>extension/$($pkg.icon)</Icon>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($pkg.engines.vscode)"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="$($pkg.galleryBanner.color)"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="$($pkg.galleryBanner.theme)"/>
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/readme.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/license.txt" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/$($pkg.icon)" Addressable="true"/>
  </Assets>
</PackageManifest>
"@

$relative = { param($f) $f.FullName.Substring($root.Length + 1).Replace('\', '/') }
$files = @('package.json', 'readme.md', 'license.txt', $pkg.icon) +
    (Get-ChildItem $root -Filter 'package.nls*.json' | ForEach-Object { $_.Name }) +
    (Get-ChildItem (Join-Path $root 'src') -Recurse -File | ForEach-Object { & $relative $_ }) +
    (Get-ChildItem (Join-Path $root 'l10n') -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { & $relative $_ })

if (Test-Path $out) { Remove-Item $out }
$zip = [IO.Compression.ZipFile]::Open($out, 'Create')
try {
    foreach ($entry in @(@('[Content_Types].xml', $contentTypes), @('extension.vsixmanifest', $manifest))) {
        $w = New-Object IO.StreamWriter($zip.CreateEntry($entry[0]).Open(), (New-Object Text.UTF8Encoding($false)))
        $w.Write($entry[1])
        $w.Close()
    }
    foreach ($f in $files) {
        $source = if ($f -eq 'readme.md' -and $Readme) { $Readme } else { Join-Path $root $f }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $source, "extension/$f") | Out-Null
    }
} finally {
    $zip.Dispose()
}
Write-Host "Created: $out"
