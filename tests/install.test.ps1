# Tests a fresh Windows profile without launching Harness or reading a real profile.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$before = $env:USERPROFILE
$local = $env:LOCALAPPDATA
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('harness-test-' + [guid]::NewGuid().ToString())
$testHome = Join-Path $testRoot ('Test ' + [char]0x0416 + ' profile')
$env:USERPROFILE = $testHome
$env:LOCALAPPDATA = Join-Path $testHome 'Local'
try {
    $hostPath = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\DeepSeek Harness.exe'
    $patch = Join-Path $testHome '.dsh\profiles\desktop\cordis.patch.yml'
    $state = Join-Path $testHome '.codex\deepseek-harness'
    $launcher = Join-Path $testHome '.local\bin\harness-chat.cmd'
    foreach ($f in @($patch,$hostPath)) { [void][IO.Directory]::CreateDirectory((Split-Path -Parent $f)) }
    [IO.File]::WriteAllText($hostPath,'fixture only')
    $prior = '- id: keep-my-settings'
    [IO.File]::WriteAllText($patch,$prior)
    $setup = Join-Path $root 'install.ps1'
    & $setup | Out-Null
    if ((Test-Path -LiteralPath $state) -or [IO.File]::ReadAllText($patch) -ne $prior) { throw 'Preview changed profile' }
    & $setup -Install | Out-Null
    foreach ($file in @('scripts\discuss.py','scripts\bridge.py','scripts\transport.cjs','scripts\server.py','scripts\routes.cjs','scripts\semantic.py','scripts\sections.py','scripts\meter.py','scripts\setup_models.py','scripts\retention.cjs','references\documents.md')) {
        if (!(Test-Path -LiteralPath (Join-Path $testHome ".codex\skills\deepseek-harness\$file"))) { throw "Missing $file" }
    }
    $docBin = Join-Path $testHome '.local\bin\codex-deepseek.ps1'
    if (!(Test-Path -LiteralPath $docBin)) {throw 'Missing document launcher'}
    $after = [IO.File]::ReadAllText($patch)
    $m = [regex]::Match($after,"name: '(file:[^']+)'")
    if (!$after.StartsWith($prior) -or !$m.Success) { throw 'Invalid patch' }
    $entry = [Uri]::new($m.Groups[1].Value).LocalPath
    if (!(Test-Path -LiteralPath $entry) -or !(Test-Path -LiteralPath $launcher)) { throw 'Missing installation file' }
    if ([IO.File]::ReadAllText((Join-Path $state 'desktop.before.yml')) -ne $prior) { throw 'Wrong backup' }
    $rejected = $false
    try { & $setup -Install | Out-Null } catch { $rejected = $_.Exception.Message -like '*already exists*' }
    if (!$rejected -or [IO.File]::ReadAllText($patch) -ne $after) { throw 'Repeated installation changed the profile' }
    Write-Output 'OK - preview, installation, ACL, file URI, original settings, backup and repeat installation.'
} finally {
    $env:USERPROFILE = $before
    $env:LOCALAPPDATA = $local
    $base = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
    $resolved = (Resolve-Path -LiteralPath $testRoot).ProviderPath
    if (!$env:HARNESS_KEEP_FIXTURES -and (Split-Path -Parent $resolved) -eq $base -and (Split-Path -Leaf $resolved) -match '^harness-test-[a-f0-9-]{36}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
