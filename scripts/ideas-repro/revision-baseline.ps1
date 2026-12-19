$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$files = @(
  Get-ChildItem "app/ideas" -Recurse -File
  Get-Item "DESIGN.md", "lib/ideas.ts", "lib/ai-actions.ts", "lib/db/schema.ts", "scripts/verify-ideas.ts", "scripts/verify-ai-actions.ts", "scripts/verify-ai-ui.ts"
  Get-ChildItem "drizzle" -Recurse -File
)
$rows = $files | Sort-Object FullName -Unique | ForEach-Object {
  [pscustomobject]@{ path = $_.FullName.Substring($root.Length + 1); sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash; modifiedUtc = $_.LastWriteTimeUtc.ToString("o") }
}
$rows | ConvertTo-Json -Depth 4 | Set-Content "scripts/ideas-repro/revision-baseline.json" -Encoding utf8
$changed = @()
foreach ($row in $rows) {
  $file = Get-Item -LiteralPath $row.path
  if ((Get-FileHash -LiteralPath $row.path -Algorithm SHA256).Hash -ne $row.sha256 -or $file.LastWriteTimeUtc.ToString("o") -ne $row.modifiedUtc) { $changed += $row.path }
}
if ($changed.Count) { throw "Concurrent changes: $changed" }
Write-Output "Baseline recorded; immediate second read stable ($($rows.Count) files)."
