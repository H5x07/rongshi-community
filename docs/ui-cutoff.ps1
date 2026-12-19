$cutoff = Get-Date '2026-11-01 17:56:30'
while ((Get-Date) -lt $cutoff) { Start-Sleep -Seconds 10 }
$targets = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*opencode*' }
$log = 'D:\my work\代码\rongshi-community\docs\ui-cutoff.log'
Add-Content -Path $log -Value ("[{0}] cutoff reached; targets={1}" -f (Get-Date -Format 'HH:mm:ss'), ($targets.ProcessId -join ','))
foreach ($p in $targets) {
  try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; Add-Content -Path $log -Value ("killed {0}" -f $p.ProcessId) }
  catch { Add-Content -Path $log -Value ("failed {0}: {1}" -f $p.ProcessId, $_.Exception.Message) }
}
Add-Content -Path $log -Value ("[{0}] done" -f (Get-Date -Format 'HH:mm:ss'))
