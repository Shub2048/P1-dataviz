# Copies just the website files into .\publish, ready to upload to GitHub (Shub2048/P1-dataviz)
# and serve with GitHub Pages. Left out: the Word report in "data files", the local server, the
# build scripts and the .claude settings. Re-run after changing the site:  & ".\build-publish.ps1"
$src = $PSScriptRoot
$out = Join-Path $src "publish"
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path $out | Out-Null

foreach ($file in "index.html", "events.html", "styles.css", "fonts.css") { Copy-Item -LiteralPath (Join-Path $src $file) -Destination $out }
foreach ($dir in "viz", "images") { Copy-Item -LiteralPath (Join-Path $src $dir) -Destination $out -Recurse }
# Only the data the pages load (event-titles.json is used by the history build, not the site).
New-Item -ItemType Directory -Force -Path (Join-Path $out "data") | Out-Null
foreach ($file in "gpin.json", "events.json", "crops-by-country.json", "crop-shares.json", "crop-colors.json", "area-yield-export.json") {
  Copy-Item -LiteralPath (Join-Path $src "data\$file") -Destination (Join-Path $out "data")
}

@'
# Agricultural Trajectories: Brazil, China, India

An interactive data story comparing agriculture in Brazil, China and India from 1961 to 2024:
charts of production, crops, area harvested, yields and exports, set against a timeline of the
policies and events behind them. Most data comes from FAOSTAT (Food and Agriculture Organization
of the United Nations). Images: Wikimedia Commons, credited under each image.

- `index.html`: the story and the interactive charts
- `events.html`: the complete history, 1961 to today
- `viz/`: chart code (plain JavaScript modules, no build step)
- `data/`: chart data (JSON)

P1 project on Data Visualization, IDC School of Design, IIT Bombay.
'@ | Set-Content -LiteralPath (Join-Path $out "README.md") -Encoding UTF8

$files = Get-ChildItem -LiteralPath $out -Recurse -File
"{0} files, {1:N1} MB in {2}" -f $files.Count, (($files | Measure-Object Length -Sum).Sum / 1MB), $out
