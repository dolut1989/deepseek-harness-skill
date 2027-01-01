# Run against a checkout of the published v0.1.0 , v0.2.0 or v0.3.0 tag. This never launches the desktop app.
param([Parameter(Mandatory=$true)][string]$Previous)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$priorHome = $env:USERPROFILE
$priorLocal = $env:LOCALAPPDATA
$testHome = Join-Path ([IO.Path]::GetTempPath()) ('upgrade ' + [guid]::NewGuid().ToString())
$env:USERPROFILE = $testHome
$env:LOCALAPPDATA = Join-Path $testHome 'Local'
try {
    $hostPath = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\DeepSeek Harness.exe'
    $patch = Join-Path $testHome '.dsh\profiles\desktop\cordis.patch.yml'
    $state = Join-Path $testHome '.codex\deepseek-harness'
    $skill = Join-Path $testHome '.codex\skills\deepseek-harness'
    foreach ($f in @($patch,$hostPath)) { [void][IO.Directory]::CreateDirectory((Split-Path -Parent $f)) }
    [IO.File]::WriteAllText($hostPath,'fixture only')
    [IO.File]::WriteAllText($patch,'- id: existing')
    & (Join-Path $Previous 'install.ps1') -Install | Out-Null
    $conf = (Get-FileHash -LiteralPath $patch).Hash
    $setup = Join-Path $root 'install.ps1'
    $history = Join-Path $state 'runs\example\answer.md'
    $bindings = Join-Path $state 'bindings.jsonl'
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $history))
    [IO.File]::WriteAllText($history,'example reply')
    [IO.File]::WriteAllText($bindings,'example binding')
    $doc = Join-Path $skill 'SKILL.md'
    $before = [IO.File]::ReadAllBytes($doc)
    & $setup -Upgrade | Out-Null
    if (Test-Path (Join-Path $skill 'scripts\sections.py')) { throw 'Preview changed profile' }
    [IO.File]::AppendAllText($doc,'local change')
    $blocked = $false
    try { & $setup -Upgrade -Install | Out-Null } catch { $blocked = $_.Exception.Message -like 'Modified v0.*' }
    if (!$blocked -or !([IO.File]::ReadAllText($doc).EndsWith('local change'))) { throw 'Custom copy lost' }
    [IO.File]::WriteAllBytes($doc,$before)
    & $setup -Upgrade -Install | Out-Null
    if ((Get-FileHash -LiteralPath $patch).Hash -ne $conf -or [IO.File]::ReadAllText($history) -ne 'example reply' -or
        [IO.File]::ReadAllText($bindings) -ne 'example binding') { throw 'State changed' }
    $backup = Get-ChildItem -LiteralPath $state -Directory -Filter 'before-0.4.0-*'
    if (!$backup -or [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $backup.FullName 'SKILL.md'))) -ne [Convert]::ToBase64String($before)) { throw 'Previous descriptor missing' }
    foreach ($item in @('SKILL.md','references\documents.md','scripts\bridge.py','scripts\discuss.py','scripts\server.py','scripts\transport.cjs','scripts\routes.cjs','scripts\cli.cjs','scripts\api.cjs','scripts\sections.py','scripts\semantic.py','scripts\meter.py','scripts\setup_models.py','scripts\retention.cjs')) {
        if ((Get-FileHash (Join-Path $skill $item)).Hash -ne (Get-FileHash (Join-Path $root "skills\deepseek-harness\$item")).Hash) { throw "Package mismatch: $item" }
    }
    Write-Output 'OK - upgraded prior release, kept profile, bindings and history, verified backup, refused local edits.'
} finally {
    $env:USERPROFILE=$priorHome
    $env:LOCALAPPDATA=$priorLocal
}
