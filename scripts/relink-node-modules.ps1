# Keeps node_modules OUTSIDE OneDrive.
# npm replaces the node_modules junction with a real folder every time it installs packages.
# Run this after any `npm install`:   powershell -File scripts/relink-node-modules.ps1
# The real folder must itself be named "node_modules" so Node can find sibling packages.

$project = Split-Path -Parent $PSScriptRoot
$link    = Join-Path $project 'node_modules'
$store   = Join-Path $env:USERPROFILE '.angles-deps'
$target  = Join-Path $store 'node_modules'

$item = Get-Item -LiteralPath $link -Force -ErrorAction SilentlyContinue
if ($item -and $item.LinkType -eq 'Junction') { Write-Host 'node_modules is already a junction. Nothing to do.'; exit 0 }
if (-not $item) { Write-Host 'No node_modules folder found. Run npm install first.'; exit 1 }

New-Item -ItemType Directory -Force $store | Out-Null
if (Test-Path -LiteralPath $target) {
  # Replace the old copy only after moving the fresh install aside, so nothing is lost.
  $old = Join-Path $store ("node_modules-old-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  Move-Item -LiteralPath $target -Destination $old
  Write-Host "Previous copy kept at $old (delete it when you are happy)."
}
Move-Item -LiteralPath $link -Destination $target
New-Item -ItemType Junction -Path $link -Target $target | Out-Null
Write-Host "node_modules now lives at $target and is linked into the project."
