# Builds events.html (the complete history page) from the project report:
#   "data files\Agricultural Trajectories Project Report.docx"
# It reads section "2.2 From 1961 to today" (one timeline per country, with every image and its caption)
# and section "2.1 Brief history till 1961" (shown as a closed "Before 1961" dropdown per country).
# The report's images are copied to images\ with readable names.
# Edit the report, then re-run:  & ".\build-history.ps1"
param(
  [string]$Docx = (Join-Path $PSScriptRoot "data files\Agricultural Trajectories Project Report.docx"),
  [string]$Out = (Join-Path $PSScriptRoot "events.html"),
  [string]$ImageDir = (Join-Path $PSScriptRoot "images")
)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
$RelNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

# ---------- read the .docx ----------
$zip = [IO.Compression.ZipFile]::OpenRead($Docx)
function Read-Entry($name) {
  $reader = New-Object IO.StreamReader($zip.GetEntry($name).Open(), [Text.Encoding]::UTF8)
  try { $reader.ReadToEnd() } finally { $reader.Dispose() }
}
[xml]$doc = Read-Entry "word/document.xml"
[xml]$rels = Read-Entry "word/_rels/document.xml.rels"
$relMap = @{}; foreach ($r in $rels.Relationships.Relationship) { $relMap[$r.Id] = "word/" + $r.Target }

$ns = New-Object Xml.XmlNamespaceManager $doc.NameTable
$ns.AddNamespace("w", $W)
$ns.AddNamespace("a", "http://schemas.openxmlformats.org/drawingml/2006/main")
$ns.AddNamespace("wp", "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing")

function Encode([string]$t) { [Net.WebUtility]::HtmlEncode($t).Replace("&#39;", "'") }

# One entry per paragraph: style, plain text, html (bold -> <strong>), images.
$paras = foreach ($p in $doc.SelectNodes("//w:body/w:p", $ns)) {
  $style = $p.SelectSingleNode("w:pPr/w:pStyle", $ns)
  $plain = ""; $html = ""; $open = $false; $images = @()
  foreach ($r in $p.SelectNodes(".//w:r", $ns)) {
    $t = ($r.SelectNodes("w:t", $ns) | ForEach-Object { $_.InnerText }) -join ""
    $b = $r.SelectSingleNode("w:rPr/w:b", $ns)
    $bold = $b -and $b.GetAttribute("val", $W) -notin @("0", "false") -and $t.Trim()
    if ($t) {
      if ($bold -and -not $open) { $html += "<strong>"; $open = $true }
      if (-not $bold -and $open -and $t.Trim()) { $html += "</strong>"; $open = $false }
      $html += Encode $t; $plain += $t
    }
    foreach ($blip in $r.SelectNodes(".//a:blip", $ns)) {
      $docPr = $r.SelectSingleNode(".//wp:docPr", $ns)
      $images += [pscustomobject]@{ entry = $relMap[$blip.GetAttribute("embed", $RelNs)]; alt = $(if ($docPr) { $docPr.GetAttribute("descr") } else { "" }) }
    }
  }
  if ($open) { $html += "</strong>" }
  $html = $html -replace '</strong>(\s*)<strong>', '$1'
  # Hyperlinks (e.g. the "via Wikimedia Commons" source link in each image credit): link their text.
  foreach ($h in $p.SelectNodes(".//w:hyperlink", $ns)) {
    $url = $relMap[$h.GetAttribute("id", $RelNs)]
    $linkText = Encode ((($h.SelectNodes(".//w:t", $ns) | ForEach-Object { $_.InnerText }) -join "").Trim())
    if (-not $url -or -not $linkText) { continue }
    $url = $url -replace '^word/', ''
    $at = $html.LastIndexOf($linkText)
    if ($at -ge 0) {
      $html = $html.Substring(0, $at) + "<a href=`"$(Encode $url)`" target=`"_blank`" rel=`"noopener`">$linkText</a>" + $html.Substring($at + $linkText.Length)
    }
  }
  [pscustomobject]@{ style = $(if ($style) { $style.GetAttribute("val", $W) } else { "" }); plain = $plain.Trim(); html = $html.Trim(); images = $images }
}

# ---------- split into sections and countries ----------
$countryKey = @{ "India" = "india"; "China" = "china"; "Brazil" = "brazil" }
$section = $null
$intro = $null
$data = @{ "2.1" = [ordered]@{}; "2.2" = [ordered]@{} }
$current = $null
$pendingAlt = $null

foreach ($p in $paras) {
  if ($p.style -eq "Heading3" -and $p.plain -match '^(2\.[12])\b') { $section = $Matches[1]; $current = $null; continue }
  if ($p.style -like "Heading2" -or ($p.style -eq "Heading3" -and $p.plain -notmatch '^2\.[12]')) { if ($section) { $section = $null }; continue }
  if (-not $section) { continue }

  if ($p.style -eq "Heading4" -and $p.plain -match '^(India|China|Brazil):\s*(.+)$') {
    $current = [ordered]@{ key = $countryKey[$Matches[1]]; name = $Matches[1]; title = $Matches[2]; lead = $null; items = New-Object Collections.ArrayList; agenda = $null }
    $data[$section][$current.key] = $current
    continue
  }
  if (-not $current) { if ($section -eq "2.2" -and $p.plain -and -not $intro) { $intro = $p.html }; continue }

  # "[image: ...]" lines are alt text for the picture that follows.
  if ($p.plain -match '^\[image:\s*(.+)\]$') { $pendingAlt = $Matches[1]; continue }
  if ($p.images.Count) {
    foreach ($img in $p.images) {
      $alt = if ($img.alt) { $img.alt } else { $pendingAlt }
      [void]$current.items.Add([pscustomobject]@{ type = "figure"; entry = $img.entry; alt = $alt; caption = $null })
    }
    $pendingAlt = $null
    continue
  }
  if (-not $p.plain) { continue }
  $last = if ($current.items.Count) { $current.items[$current.items.Count - 1] } else { $null }
  if ($last -and $last.type -eq "figure" -and -not $last.caption) { $last.caption = $p; continue }
  if ($p.plain -match '^([^;]{1,24});\s*') {
    $dash = '$1' + [char]0x2013 + '$2'
    $when = $Matches[1].Trim() -replace '([\ds])\s*-\s*(\d)', $dash
    $body = $p.html -replace '^[^;]{1,40};\s*', ''
    [void]$current.items.Add([pscustomobject]@{ type = "event"; when = $when; html = $body })
    continue
  }
  if ($p.plain -like "The main agricultural agenda*") { $current.agenda = $p.html; continue }
  if (-not $current.lead -and -not $current.items.Count) { $current.lead = $p.html; continue }
  Write-Warning "Unplaced paragraph in $($current.name): $($p.plain.Substring(0, [Math]::Min(60, $p.plain.Length)))"
}

# ---------- data/events.json for the interactive timeline and its event panel ----------
# One event per dated entry in section 2.2. Title = the first bold term (or the opening phrase);
# description = the sentences without figures; numbers = the sentences with figures (shown as "What followed").
function Get-Plain([string]$html) { [Net.WebUtility]::HtmlDecode(($html -replace '<[^>]+>', '')).Trim() }
function Get-YearRange([string]$when) {
  $w = $when -replace [char]0x2013, '-'
  if ($w -match '^(\d{4})(s?)-(\d{2,4})(s?)$') {
    $a = [int]$Matches[1]; $b = $Matches[3]; $decades = $Matches[4] -eq "s"
    $end = if ($b.Length -eq 2) { [int]("$([Math]::Floor($a / 100))$b") } else { [int]$b }
    if ($decades) { $end += 9 }  # "1970s-80s" -> 1970-1989
    return @($a, $end)
  }
  if ($w -match '^(\d{4})s$') { $a = [int]$Matches[1]; return @($a, ($a + 9)) }
  if ($w -match '^(\d{4})') { $a = [int]$Matches[1]; return @($a, $a) }
  return $null
}
# A figure: any number that is not a year, nor the end of a year range ("1964–66"), nor a section number.
$figure = '(?<![\d,.–-])(?!(?:1[5-9]|20)\d{2}(?![\d,.]*\s?(?:%|×|million|billion|tonnes|hectares|people)))\d[\d,.]*(?:\s?(?:%|×))?|₹\s?[\d,]+'
$eventList = New-Object Collections.ArrayList
# Short panel titles, written by hand: "country|year label" -> title. Events missing here get an automatic title.
$titlesFile = Join-Path $PSScriptRoot "data\event-titles.json"
$titles = @{}
if (Test-Path -LiteralPath $titlesFile) {
  (Get-Content -LiteralPath $titlesFile -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $titles[$_.Name] = $_.Value }
}
$jsonCountry = @{ india = "India"; china = "China (mainland)"; brazil = "Brazil" }
foreach ($k in "india", "china", "brazil") {
  $c = $data["2.2"][$k]
  if (-not $c) { continue }
  foreach ($item in @($c.items | Where-Object type -eq "event")) {
    $range = Get-YearRange $item.when
    if (-not $range) { Write-Warning "No years in '$($item.when)'"; continue }
    $text = Get-Plain $item.html
    $bold = [regex]::Match($item.html, '<strong>(.+?)</strong>')
    $title = if ($bold.Success) { Get-Plain $bold.Groups[1].Value } else { ($text -split '[,;:]| \(| which ')[0].Trim() }
    if ($title.Length -gt 70) { $title = $title.Substring(0, 67).TrimEnd() + [char]0x2026 }
    $title = $title.Substring(0, 1).ToUpper() + $title.Substring(1)
    $titleKey = "$k|$($item.when)"
    if ($titles.ContainsKey($titleKey)) { $title = $titles[$titleKey] } else { Write-Warning "No title in event-titles.json for $titleKey (using '$title')" }
    # Sentences: split after . ! ? when the next word starts with a capital (keeps "govt." and "U.S." whole).
    $sentences = @([regex]::Split($text, '(?<=[.!?”])\s+(?=[A-Z“])') | Where-Object { $_.Trim() })
    $withNums = @($sentences | Where-Object { $_ -match $figure })
    $plainOnes = @($sentences | Where-Object { $_ -notmatch $figure })
    if (-not $plainOnes.Count) { $plainOnes = @($sentences[0]); $withNums = @($sentences | Select-Object -Skip 1) }
    [void]$eventList.Add([ordered]@{
      country = $jsonCountry[$k]
      start = [Math]::Max(1961, $range[0])
      end = $range[1]
      label = $item.when
      title = $title
      description = ($plainOnes -join " ")
      numbers = @($withNums)
    })
  }
}
$eventsOut = Join-Path $PSScriptRoot "data\events.json"
[IO.File]::WriteAllText($eventsOut, (ConvertTo-Json @($eventList) -Depth 4), (New-Object Text.UTF8Encoding $false))
"Wrote $eventsOut ($($eventList.Count) events)"

# ---------- images ----------
New-Item -ItemType Directory -Force $ImageDir | Out-Null
function Get-Slug([string]$text) {
  $s = $text.ToLowerInvariant().Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}', ''
  $s = ($s -replace "['’]", '' -replace '[^a-z0-9]+', '-').Trim('-')
  if ($s.Length -gt 60) { $s = $s.Substring(0, 60).TrimEnd('-') }
  $s
}
$used = @{}
$imageCount = 0
foreach ($sec in "2.1", "2.2") {
  foreach ($c in $data[$sec].Values) {
    foreach ($fig in @($c.items | Where-Object type -eq "figure")) {
      $ext = [IO.Path]::GetExtension($fig.entry)
      $name = "$($c.key)-$(Get-Slug $fig.alt)"
      if ($used.ContainsKey($name)) { $name += "-$($used[$name] + 1)" }
      $used[$name] = 1 + [int]$used[$name]
      $file = "$name$ext"
      $entry = $zip.GetEntry($fig.entry)
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $ImageDir $file), $true)
      $fig | Add-Member -NotePropertyName src -NotePropertyValue "images/$file"
      $imageCount++
    }
  }
}
$zip.Dispose()

# ---------- html ----------
# Quantities (not years) render in the sans, like the main story.
function Add-Nums([string]$html) {
  [regex]::Replace($html, '(?<![\w>])(\d[\d,.]*(?:\s?(?:%|×))|\d[\d,.]*\s(?:million|billion|thousand)(?:\s(?:tonnes|hectares|people))?)', '<span class="num">$1</span>')
}
function Split-Credit([string]$html) {
  # "... the kind of damage ... Photo: Pushkarv, CC BY-SA 3.0, via Wikimedia Commons"
  $m = [regex]::Match($html, '^(.*?[.!?)”])\s+((?:Photo|Image|Map|Cartoon|Poster):.*)$')
  if ($m.Success) { return @($m.Groups[1].Value, $m.Groups[2].Value) }
  return @($html, "")
}

$sb = New-Object Text.StringBuilder
function Line([string]$text, [int]$indent = 0) { [void]$sb.AppendLine((" " * $indent) + $text) }

function Write-Timeline($items, [int]$indent) {
  Line '<ol class="timeline">' $indent
  $i = 0
  while ($i -lt $items.Count) {
    $item = $items[$i]
    if ($item.type -eq "event") {
      Line '<li>' ($indent + 2)
      Line "<span class=`"when`">$(Encode $item.when)</span>" ($indent + 4)
      Line "<p>$(Add-Nums $item.html)</p>" ($indent + 4)
      Line '</li>' ($indent + 2)
      $i++
      continue
    }
    # Consecutive pictures share one row.
    $group = @()
    while ($i -lt $items.Count -and $items[$i].type -eq "figure") { $group += $items[$i]; $i++ }
    Line '<li class="timeline-figures">' ($indent + 2)
    Line "<div class=`"figure-row`" data-count=`"$($group.Count)`">" ($indent + 4)
    foreach ($fig in $group) {
      $caption, $credit = if ($fig.caption) { Split-Credit $fig.caption.html } else { @("", "") }
      $alt = Encode $fig.alt
      Line '<figure class="story-figure">' ($indent + 6)
      Line "<a class=`"figure-media`" href=`"$($fig.src)`" target=`"_blank`" rel=`"noopener`" title=`"Open the full-size image`"><img src=`"$($fig.src)`" alt=`"$alt`" loading=`"lazy`" /></a>" ($indent + 8)
      $creditHtml = if ($credit) { " <span class=`"figure-credit`">$credit</span>" } else { "" }
      Line "<figcaption>$caption$creditHtml</figcaption>" ($indent + 8)
      Line '</figure>' ($indent + 6)
    }
    Line '</div>' ($indent + 4)
    Line '</li>' ($indent + 2)
  }
  Line '</ol>' $indent
}

$order = "india", "china", "brazil"
$main = $data["2.2"]; $pre = $data["2.1"]
$lastYear = 2026

Line '<!DOCTYPE html>'
Line '<html lang="en">'
Line '<head>' 2
Line '<meta charset="UTF-8" />' 4
Line '<meta name="viewport" content="width=device-width, initial-scale=1" />' 4
Line '<title>Complete Agricultural History of Brazil, China and India</title>' 4
Line '<link rel="stylesheet" href="fonts.css" />' 4
Line '<link rel="stylesheet" href="styles.css" />' 4
Line '</head>' 2
Line '<body>' 2
Line '<!-- Generated by build-history.ps1 from "data files/Agricultural Trajectories Project Report.docx". Edit the report and re-run. -->' 4
Line '<header class="topbar">' 4
Line '<div class="topbar-inner">' 6
Line '<a class="topbar-title" href="./">Agricultural Trajectories</a>' 8
Line '<a class="topbar-back" href="./">&larr; Back to the interactive story</a>' 8
Line '</div>' 6
Line '</header>' 4
Line ''
Line '<main class="story">' 4
Line '<header class="hero col">' 6
Line "<p class=`"kicker`">Complete history &middot; 1961&ndash;$lastYear</p>" 8
Line '<h1>Complete Agricultural History of Brazil, China and India</h1>' 8
Line '<p class="dek">Picks up where the Brief history till 1961 ends and follows each country to the present.</p>' 8
Line '<p class="byline"><span>P1 project on Data Visualization</span><time datetime="2026-11-26">26 November 2026</time></p>' 8
Line '</header>' 6
Line ''
if ($intro) {
  Line '<section class="col body">' 6
  Line "<p>$intro</p>" 8
  Line '</section>' 6
  Line ''
}
Line '<nav class="col jump" aria-label="Jump to a country">' 6
Line '<span class="jump-label">Jump to</span>' 8
foreach ($k in $order) { if ($main[$k]) { Line "<a href=`"#$k`" data-country=`"$k`"><span class=`"swatch`"></span>$($main[$k].name)</a>" 8 } }
Line '</nav>' 6

foreach ($k in $order) {
  $c = $main[$k]
  if (-not $c) { continue }
  Line ''
  Line "<section id=`"$k`" class=`"col country`" data-country=`"$k`" aria-labelledby=`"$k-title`">" 6
  Line "<p class=`"country-tag`"><span class=`"swatch`"></span>$($c.name)</p>" 8
  Line "<h3 id=`"$k-title`">$(Encode $c.title)</h3>" 8
  $b = $pre[$k]
  if ($b) {
    Line "<details class=`"pre1961`" id=`"$k-before-1961`">" 8
    Line '<summary>' 10
    Line '<span class="pre1961-kicker">Before 1961</span>' 12
    Line "<span class=`"pre1961-title`">Missed the background? $($c.name) till 1961: $(Encode $b.title)</span>" 12
    Line '</summary>' 10
    Line '<div class="pre1961-body">' 10
    Write-Timeline $b.items 12
    if ($b.agenda) {
      Line '<aside class="agenda">' 12
      Line '<p class="agenda-label">The agenda in 1961</p>' 14
      Line "<p>$(Add-Nums $b.agenda)</p>" 14
      Line '</aside>' 12
    }
    Line '</div>' 10
    Line '</details>' 8
  }
  if ($c.lead) {
    Line '<aside class="agenda country-lead">' 8
    Line '<p class="agenda-label">In 1961</p>' 10
    Line "<p>$(Add-Nums $c.lead)</p>" 10
    Line '</aside>' 8
  }
  Write-Timeline $c.items 8
  if ($c.agenda) {
    Line '<aside class="agenda">' 8
    Line '<p class="agenda-label">The agenda, 1961 to today</p>' 10
    Line "<p>$(Add-Nums $c.agenda)</p>" 10
    Line '</aside>' 8
  }
  Line '</section>' 6
}

Line ''
Line '<section class="col sources" aria-labelledby="sources-title">' 6
Line '<h2 id="sources-title">Sources</h2>' 8
Line '<ul class="source-list">' 8
Line '<li>Food and Agriculture Organization of the United Nations. FAOSTAT. <a href="https://www.fao.org/faostat/" target="_blank" rel="noopener">fao.org/faostat</a></li>' 10
Line '<li>Images: Wikimedia Commons, credited under each image.</li>' 10
Line '</ul>' 8
Line '<a class="cta" href="./"><span aria-hidden="true">&larr;</span> Back to the interactive story</a>' 8
Line '</section>' 6
Line '</main>' 4
Line '</body>' 2
Line '</html>'

[IO.File]::WriteAllText($Out, $sb.ToString(), (New-Object Text.UTF8Encoding $false))
foreach ($k in $order) {
  "{0}: {1} events, {2} images from 1961; before 1961: {3} events, {4} images" -f $k,
    @($main[$k].items | Where-Object type -eq "event").Count, @($main[$k].items | Where-Object type -eq "figure").Count,
    @($pre[$k].items | Where-Object type -eq "event").Count, @($pre[$k].items | Where-Object type -eq "figure").Count
}
"Wrote $Out ($imageCount images in $ImageDir)"
