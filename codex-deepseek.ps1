# Keep installation and project paths separate. Never pass a question through cmd.exe.
$scriptPath = Join-Path $env:USERPROFILE '.codex\skills\deepseek-harness\scripts\bridge.py'
$python = (Get-Command python.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $python -I -B -X utf8 $scriptPath @args
exit $LASTEXITCODE
