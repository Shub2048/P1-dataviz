# Builds data/crop-shares.json: what share of a country's total harvested area / production its
# top 10 and top 20 crops make up, every year. Used by the "Top crops" bar chart.
#
# The source rankings sheet only gives the top-5 and top-10 shares (shareOfTotal in
# data/crops-by-country.json). The country total is recovered from the top-10 share
# (total = top-10 sum / top-10 share; the top-5 row gives the identical total), and the
# top-20 share is then top-20 sum / total.
# Re-run after replacing data/crops-by-country.json:  & ".\build-crop-shares.ps1"
param(
  [string]$Crops = (Join-Path $PSScriptRoot "data\crops-by-country.json"),
  [string]$Out = (Join-Path $PSScriptRoot "data\crop-shares.json")
)

$d = Get-Content -LiteralPath $Crops -Raw -Encoding UTF8 | ConvertFrom-Json
$inv = [Globalization.CultureInfo]::InvariantCulture
$sb = New-Object Text.StringBuilder
[void]$sb.Append('{"note":"Share of the country total (0-1) made up by its top 10 and top 20 crops that year.",')
$metricParts = foreach ($m in "area", "production") {
  $yearParts = foreach ($y in $d.yearMin..$d.yearMax) {
    $countryParts = foreach ($c in $d.countries) {
      $list = @($d.series.$m."$y".$c)
      $share10 = $d.shareOfTotal.$m."$y".$c.'10'
      if (-not $share10 -or $list.Count -lt 10) { continue }
      $sum = { param($n) ($list[0..([Math]::Min($n, $list.Count) - 1)] | ForEach-Object { [double]$_[1] } | Measure-Object -Sum).Sum }
      $total = (& $sum 10) / [double]$share10
      $s20 = (& $sum 20) / $total
      '"{0}":{{"10":{1},"20":{2}}}' -f $c, ([double]$share10).ToString("0.######", $inv), $s20.ToString("0.######", $inv)
    }
    '"{0}":{{{1}}}' -f $y, ($countryParts -join ",")
  }
  '"{0}":{{{1}}}' -f $m, ($yearParts -join ",")
}
[void]$sb.Append(($metricParts -join ",") + "}")
[IO.File]::WriteAllText($Out, $sb.ToString(), (New-Object Text.UTF8Encoding $false))
"Wrote $Out"
