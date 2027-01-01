# Windows PowerShell 5.1 or PowerShell 7. Preview by default.
[CmdletBinding()]
param([switch]$Install,[switch]$Upgrade)
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Windows is required.' }
$source = Join-Path $PSScriptRoot 'skills\deepseek-harness'
$target = Join-Path $env:USERPROFILE '.codex\skills\deepseek-harness'
$state = Join-Path $env:USERPROFILE '.codex\deepseek-harness'
$bin = Join-Path $env:USERPROFILE '.local\bin\harness-chat.cmd'
$patch = Join-Path $env:USERPROFILE '.dsh\profiles\desktop\cordis.patch.yml'
$exe = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\DeepSeek Harness.exe'
$files = @('SKILL.md','agents\openai.yaml','scripts\api.cjs','scripts\cli.cjs','scripts\core.cjs','scripts\discovery.mjs','references\protocol.md')
$documentBin = Join-Path $env:USERPROFILE '.local\bin\codex-deepseek.ps1'
$added = @('scripts\bridge.py','scripts\server.py','scripts\transport.cjs','scripts\discuss.py','references\documents.md')
$files += $added
$utf = [Text.UTF8Encoding]::new($false,$true)
$uri = [Uri]::new((Join-Path $target 'scripts\discovery.mjs')).AbsoluteUri.Replace("'","''")
$snippet = @(
    '# BEGIN deepseek-harness-skill'
    '- insert:'
    '    - id: codex-harness-discovery'
    "      name: '$uri'"
    '# END deepseek-harness-skill'
) -join [Environment]::NewLine
function Test-OrdinaryPath([string]$Path) {
    $part = [IO.Path]::GetFullPath($Path)
    while ($part) {
        if (Test-Path -LiteralPath $part) {
            $entry = Get-Item -LiteralPath $part -Force
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Link in install path: $part" }
        }
        $part = [IO.Path]::GetDirectoryName($part)
    }
}
foreach ($p in @($target,$state,$bin,$documentBin,$patch)) { Test-OrdinaryPath $p }
foreach ($f in $files) {
    $p = Join-Path $source $f
    if (!(Test-Path -LiteralPath $p -PathType Leaf)) { throw "Missing file: $f" }
}
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Install DeepSeek Harness Desktop for the current Windows user first.' }
if (!(Test-Path -LiteralPath $patch -PathType Leaf)) { throw 'Missing desktop patch. Start Harness once and check your installation.' }
$original = [IO.File]::ReadAllBytes($patch)
$yaml = $utf.GetString($original).TrimStart([char]0xfeff)
function Get-TextHash([string]$Path) {
    $text = [IO.File]::ReadAllText($Path,$utf).Replace("$([char]13)$([char]10)","$([char]10)")
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($utf.GetBytes($text))).Replace('-','') }
    finally { $sha.Dispose() }
}
function Assert-DesktopClosed {
    if (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
        throw 'Quit Harness from the system tray before installation.'
    }
}
foreach ($cmd in @('harness-chat.cmd','codex-deepseek.ps1')) {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $cmd) -PathType Leaf)) { throw "Missing launcher: $cmd" }
}
if (Test-Path -LiteralPath $documentBin) { throw "Already exists, refusing to overwrite: $documentBin" }
if ($Upgrade) {
    # Upgrade only the original public v0.1.0. Leave the existing patch and all runtime state intact.
    if (!$yaml.Replace("$([char]13)$([char]10)","$([char]10)").Contains($snippet.Replace("$([char]13)$([char]10)","$([char]10)")) -or
        !(Test-Path -LiteralPath $state -PathType Container)) { throw 'Expected an existing v0.1.0 profile.' }
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $existing = Get-Acl -LiteralPath $state
    $rules = $existing.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if (!$existing.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $me.Value) {
        throw 'Unexpected permissions on existing state.'
    }
    $originalHashes=@{
        'SKILL.md'='669E0F08BF5BCEC9BF37994D895E5AF3759793A5A17DCB361EBCBC82F934C2CC'
        'agents\openai.yaml'='B31DD1D8FE59BDAB0D100D99113D8C50D6611D8EF0467273364FF7AE732D1E25'
    }
    foreach ($f in $files) {
        $to = Join-Path $target $f
        Test-OrdinaryPath $to
        if ($added -contains $f) {
            if (Test-Path -LiteralPath $to) { throw "Would overwrite $f" }
            continue
        }
        $expected = if ($originalHashes.ContainsKey($f)) { $originalHashes[$f] } else { Get-TextHash (Join-Path $source $f) }
        if ((Get-TextHash $to) -ne $expected) { throw "Modified v0.1.0 file: $f" }
        if ($originalHashes.ContainsKey($f) -and (Get-Item -LiteralPath $to).LinkType) { throw "Linked file: $f" }
    }
    if ((Get-TextHash $bin) -ne (Get-TextHash (Join-Path $PSScriptRoot 'harness-chat.cmd'))) { throw 'Custom chat launcher.' }
    Write-Output "Upgrade v0.1.0 in $target. Back up the two original skill descriptors under $state. Keep Harness settings, bindings and runs."
    if (!$Install) { Write-Output 'Preview only. Use -Upgrade -Install to apply.'; return }
    Assert-DesktopClosed
    $backup = Join-Path $state ('before-0.2.0-' + [guid]::NewGuid().ToString())
    foreach ($f in $originalHashes.Keys) {
        $to = Join-Path $backup $f
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $to))
        [IO.File]::Copy((Join-Path $target $f),$to,$false)
    }
    foreach ($f in $added) { [IO.File]::Copy((Join-Path $source $f),(Join-Path $target $f),$false) }
    [IO.File]::Copy((Join-Path $PSScriptRoot 'codex-deepseek.ps1'),$documentBin,$false)
    foreach ($f in $originalHashes.Keys) { [IO.File]::Copy((Join-Path $source $f),(Join-Path $target $f),$true) }
    Write-Output "Upgraded. Original descriptors: $backup"
    return
}
if ($yaml.Contains('codex-harness-discovery') -or $yaml.Contains('deepseek-harness/scripts')) {
    throw 'An entry already exists. Nothing overwritten. Check the installed version.'
}
if ($yaml -match '(?m)^(---|\.\.\.|\[|\{)' -or ($yaml -match '\S' -and $yaml -notmatch '(?m)^-\s+[\w-]+:')) {
    throw 'Unexpected patch format. No changes made.'
}
foreach ($p in @($target,$state,$bin)) {
    if (Test-Path -LiteralPath $p) { throw "Already exists, refusing to overwrite: $p" }
}
Write-Output "Skill $target"
Write-Output "Commands $bin and $documentBin"
Write-Output "Private state and profile backup $state"
Write-Output "Append to $patch"
Write-Output $snippet
if (!$Install) { Write-Output 'Preview only. Close Harness and use -Install to apply.'; return }
Assert-DesktopClosed
# Create a new private state directory before writing the backup or enabling the plugin.
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $state))
[void](New-Item -ItemType Directory -Path $state -ErrorAction Stop)
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
$acl.SetOwner($me)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
Set-Acl -LiteralPath $state -AclObject $acl
$effective = Get-Acl -LiteralPath $state
$rules = $effective.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
if (!$effective.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $me.Value) {
    throw 'Could not verify the private directory permissions. Harness profile unchanged.'
}
[IO.File]::WriteAllBytes((Join-Path $state 'desktop.before.yml'),$original)
foreach ($f in $files) {
    $to = Join-Path $target $f
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $to))
    [IO.File]::Copy((Join-Path $source $f),$to,$false)
}
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $bin))
[IO.File]::Copy((Join-Path $PSScriptRoot 'harness-chat.cmd'),$bin,$false)
[IO.File]::Copy((Join-Path $PSScriptRoot 'codex-deepseek.ps1'),$documentBin,$false)
$stream = [IO.File]::Open($patch,'Open','ReadWrite','None')
try {
    $now = [byte[]]::new($stream.Length)
    $read = $stream.Read($now,0,$now.Length)
    if ($read -ne $now.Length -or [Convert]::ToBase64String($now) -ne [Convert]::ToBase64String($original)) {
        throw 'Desktop patch changed during setup. No patch written.'
    }
    $extra = $utf.GetBytes([Environment]::NewLine + $snippet + [Environment]::NewLine)
    try { $stream.Write($extra,0,$extra.Length); $stream.Flush() }
    catch { $stream.SetLength($original.Length); throw }
} finally { $stream.Dispose() }
Write-Output 'Installed. Reopen Harness and start a fresh Codex chat.'
