# Runs the watcher every five minutes, in the real mode, for the repositories given.
#   powershell -File watcher\schedule.ps1 <path of a repository>...
#   powershell -File watcher\schedule.ps1 -Remove
param(
  [switch]$Remove,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Repository
)
$ErrorActionPreference = 'Stop'
$name = 'rr-watcher'

if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
  "The task $name was removed."
  return
}
if (-not $Repository) { throw 'Give the path of at least one repository.' }
$paths = foreach ($path in $Repository) {
  if (-not (Test-Path -LiteralPath (Join-Path $path '.git'))) { throw "$path is not a git repository." }
  '"' + (Resolve-Path -LiteralPath $path).ProviderPath.TrimEnd('\') + '"'
}

$node = (Get-Command node.exe).Source
$script = Join-Path $PSScriptRoot 'watch.mjs'
# conhost --headless: without it a window would open every five minutes.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$node`" `"$script`" --run $($paths -join ' ')"
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 25)
[void](Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force)
"The task $name runs every five minutes for: $($paths -join ', ')"
