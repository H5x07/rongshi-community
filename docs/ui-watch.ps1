$log = 'D:\my work\代码\rongshi-community\docs\ui-watch.log'
$end = (Get-Date).AddHours(2)
while ((Get-Date) -lt $end) {
  $stamp = Get-Date -Format 'HH:mm:ss'
  $detail = 'D:\my work\代码\rongshi-community\app\projects\[id]'
  $files = Get-ChildItem -LiteralPath $detail -File | Sort-Object LastWriteTime -Descending
  $newest = $files | Select-Object -First 1
  $recent = $files | Where-Object { $_.LastWriteTime -gt (Get-Date).AddMinutes(-6) }
  $svg = (Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*opencode*' } | Measure-Object).Count
  $run = (Get-Item 'D:\my work\代码\rongshi-community\docs\ui-redesign-run.log')
  $line = "[$stamp] opus_proc=$svg log=" + $run.Length + " last_log=" + $run.LastWriteTime.ToString('HH:mm:ss') + " newest_detail=" + $newest.Name + "@" + $newest.LastWriteTime.ToString('HH:mm:ss') + " recent_detail_edits=" + $recent.Count
  Add-Content -Path $log -Value $line
  Start-Sleep -Seconds 300
}
