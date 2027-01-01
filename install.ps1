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
$files += $added + @('scripts\routes.cjs','scripts\retention.cjs','scripts\semantic.py','scripts\setup_models.py','scripts\sections.py','scripts\meter.py')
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
if ($Upgrade) {
    # Upgrade an unmodified official release. Leave the existing patch and all runtime state intact.
    if (!$yaml.Replace("$([char]13)$([char]10)","$([char]10)").Contains($snippet.Replace("$([char]13)$([char]10)","$([char]10)")) -or
        !(Test-Path -LiteralPath $state -PathType Container)) { throw 'Expected an existing official profile.' }
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $existing = Get-Acl -LiteralPath $state
    $rules = $existing.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if (!$existing.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $me.Value) {
        throw 'Unexpected permissions on existing state.'
    }
    $hasDocuments = Test-Path -LiteralPath $documentBin
    if ($hasDocuments -and (Test-Path -LiteralPath (Join-Path $target 'scripts\routes.cjs'))) {
        $version='v0.3.0'
        if ((Get-TextHash $documentBin) -ne (Get-TextHash (Join-Path $PSScriptRoot 'codex-deepseek.ps1'))) { throw 'Custom document launcher.' }
        $originalHashes=@{
            'SKILL.md'='775CE16848166F997A6D805219F9A18B61BB8FF8107D3A27A599C817273AFA74'
            'agents\openai.yaml'='150DC7ACEECC8E337FFDE92AC1F01BCD8CC8C845CDAD46C56B134E3E0D820DE7'
            'references\documents.md'='68FF1E3D9BE2552D0C6034FD02B8932AB103DAC54E0595159602AE6C086DBDF7'
            'references\protocol.md'='EDF813CE46464E788AA6D81E34CC25264A385CB225BAD0024B95A2874B614DE2'
            'scripts\api.cjs'='86AC218BF4A2DF4FA434AE9E50CDAD61AC4A6457ACC41BF7FB7FA5028109A771'
            'scripts\bridge.py'='93CC6E91B86E229E6D3C92BB7F68BF35A25BD8F510704E425BB22D2B1F002BBA'
            'scripts\cli.cjs'='39F32C4091CBD0C8BFB3CDA3BB33ED7D465BB2E7CF5C8A1EBF9475DE6870A204'
            'scripts\core.cjs'='13E84ADB7728482D8B6E352ACC5DCDC3AD78E825CE1A618665605CF94D14E969'
            'scripts\discovery.mjs'='997E1E668E33825C60547ABAF8854A191CB08BCF7269D5124CA1E9053849B1F2'
            'scripts\discuss.py'='A4F815288061B5DACEF16AEFE46CA07C3307754FB7419D2E65D5EEE782CFBAF6'
            'scripts\routes.cjs'='F889FE5FE3A0CB3182E8405189E498D2BA6B654AD00093220D5ED51F2DD01023'
            'scripts\server.py'='490C1DD7D4BD36024167894A0133D8005060577B8F79EBAEF05405E10DDFA318'
            'scripts\transport.cjs'='B8AC349AC120309F3241BD465161883420C6418C693B9D03EB0E1AFE2000ECC1'
        }
    } elseif ($hasDocuments) {
        $version='v0.2.0'
        if ((Get-TextHash $documentBin) -ne (Get-TextHash (Join-Path $PSScriptRoot 'codex-deepseek.ps1'))) { throw 'Custom document launcher.' }
        $originalHashes=@{
            'SKILL.md'='D7B7A1E8C969646EC0797910F1D0912232B9F8EE76644BB7CAAC0535E03F24B0'
            'agents\openai.yaml'='44EB0E9EFA31B4AE92181E2429D820A0D0DA16D338BADE1089C06B44AF88798C'
            'references\documents.md'='347F196ECCC6D854CBE2BFE1B0108A41B69DC387563523CA10DAFCC3339C9670'
            'references\protocol.md'='A3652C6527EF28F300FFB09C1B5DCB519634B71D2F1741B90261A634B1EA0520'
            'scripts\api.cjs'='8CEBDFBCB5B22152292A8030A0CC26E5928B95F0DD22AD2243BBC0AD1663E4F4'
            'scripts\bridge.py'='195F712A0F61BDF960AAEC63485D308C086484570DE8BDA20EEB6372565B1AF6'
            'scripts\cli.cjs'='DD63D59ADFF86C3FABE4DAE8EC83969AEF66BF8F86F59CC5B9FCFFBDBFB2D745'
            'scripts\core.cjs'='13E84ADB7728482D8B6E352ACC5DCDC3AD78E825CE1A618665605CF94D14E969'
            'scripts\discovery.mjs'='997E1E668E33825C60547ABAF8854A191CB08BCF7269D5124CA1E9053849B1F2'
            'scripts\discuss.py'='76F9EE9B899E82B0FBD061C1F24C728316609B350345F57373F3F19CF2CF31C0'
            'scripts\server.py'='490C1DD7D4BD36024167894A0133D8005060577B8F79EBAEF05405E10DDFA318'
            'scripts\transport.cjs'='F1A9F61759ED8369DC38E02FB607A151EBEE343212FDD1CBB0043531C92CFBA9'
        }
    } else {
        $version='v0.1.0'
        $originalHashes=@{
            'SKILL.md'='669E0F08BF5BCEC9BF37994D895E5AF3759793A5A17DCB361EBCBC82F934C2CC'
            'agents\openai.yaml'='B31DD1D8FE59BDAB0D100D99113D8C50D6611D8EF0467273364FF7AE732D1E25'
            'references\protocol.md'='A3652C6527EF28F300FFB09C1B5DCB519634B71D2F1741B90261A634B1EA0520'
            'scripts\api.cjs'='8CEBDFBCB5B22152292A8030A0CC26E5928B95F0DD22AD2243BBC0AD1663E4F4'
            'scripts\cli.cjs'='DD63D59ADFF86C3FABE4DAE8EC83969AEF66BF8F86F59CC5B9FCFFBDBFB2D745'
            'scripts\core.cjs'='13E84ADB7728482D8B6E352ACC5DCDC3AD78E825CE1A618665605CF94D14E969'
            'scripts\discovery.mjs'='997E1E668E33825C60547ABAF8854A191CB08BCF7269D5124CA1E9053849B1F2'
        }
    }
    $added=@($files | Where-Object { !$originalHashes.ContainsKey($_) })
    foreach ($f in $files) {
        $to = Join-Path $target $f
        Test-OrdinaryPath $to
        if ($added -contains $f) {
            if (Test-Path -LiteralPath $to) { throw "Would overwrite $f" }
            continue
        }
        $expected = if ($originalHashes.ContainsKey($f)) { $originalHashes[$f] } else { Get-TextHash (Join-Path $source $f) }
        if ((Get-TextHash $to) -ne $expected) { throw "Modified $version file: $f" }
        if ($originalHashes.ContainsKey($f) -and (Get-Item -LiteralPath $to).LinkType) { throw "Linked file: $f" }
    }
    if ((Get-TextHash $bin) -ne (Get-TextHash (Join-Path $PSScriptRoot 'harness-chat.cmd'))) { throw 'Custom chat launcher.' }
    Write-Output "Upgrade $version in $target. Back up original files under $state. Keep Harness settings, bindings and runs."
    if (!$Install) { Write-Output 'Preview only. Use -Upgrade -Install to apply.'; return }
    Assert-DesktopClosed
    $backup = Join-Path $state ('before-0.4.0-' + [guid]::NewGuid().ToString())
    foreach ($f in $originalHashes.Keys) {
        $to = Join-Path $backup $f
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $to))
        [IO.File]::Copy((Join-Path $target $f),$to,$false)
    }
    foreach ($f in $added) { [IO.File]::Copy((Join-Path $source $f),(Join-Path $target $f),$false) }
    if (!$hasDocuments) { [IO.File]::Copy((Join-Path $PSScriptRoot 'codex-deepseek.ps1'),$documentBin,$false) }
    foreach ($f in $originalHashes.Keys) { [IO.File]::Copy((Join-Path $source $f),(Join-Path $target $f),$true) }
    Write-Output "Upgraded. Original files: $backup"
    return
}
if (Test-Path -LiteralPath $documentBin) { throw "Already exists, refusing to overwrite: $documentBin" }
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
