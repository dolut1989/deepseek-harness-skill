# DeepSeek Harness for Codex

[Русский](README.md) · [Windows setup](#windows-setup) · [Connection and recovery](skills/deepseek-harness/references/protocol.md) · [MIT License](LICENSE)

Ask DeepSeek for a second opinion from Codex. The reply appears in an existing, named Harness Desktop chat, so you can follow the conversation without copying messages between windows.

> **Try this in Codex**
>
> Use $deepseek-harness to ask the “Review” chat whether my retry strategy could duplicate requests. Share only the example below. Tell me where you agree and what remains uncertain.

Each project folder maps to a specific chat ID. The client rejects ambiguous titles and busy chats. It tracks the request and its turn, so other messages in the chat cannot silently replace the answer.

## Windows setup

You need Windows PowerShell 5.1 or PowerShell 7, Codex with the standard user skill directory, and DeepSeek Harness Desktop installed under `%LOCALAPPDATA%\Programs\DeepSeek Harness`. Open Harness, sign in, create a named chat and quit the app from the system tray. The installer expects an existing YAML list in `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`.

1. Choose **Code → Download ZIP** and extract the archive. Review [install.ps1](install.ps1) and the [desktop plugin](skills/deepseek-harness/scripts/discovery.mjs).
2. Open PowerShell in the extracted folder. Run the first command for a preview. Run the second when the proposed changes look right.

   ```powershell
   .\install.ps1
   .\install.ps1 -Install
   ```

3. Reopen Harness, replace `Review` with your chat title, and try the following commands. Neither calls a model.

   ```powershell
   $client = Join-Path $env:USERPROFILE '.local\bin\harness-chat.cmd'
   & $client help
   & $client list --chat 'Review'
   ```

4. Start a fresh Codex chat and try the example above. Some command-line messages and the discussion preamble are in Russian.

The installer copies the skill and launcher, creates a private directory for state, backs up the profile patch and appends one marked plugin block. It refuses to overwrite an existing setup. The client uses Node.js and WebSocket support bundled with Harness. No npm installation is required.

This is an independent integration that depends on internal desktop interfaces. Runtime discovery and launcher help were checked on Harness **0.4.0-rc.1**. Message handling was tested against a simulated host. Other versions may differ.

### If Windows blocks the installer

Check `Get-ExecutionPolicy -List`. If local scripts are allowed and the script is marked as downloaded, inspect the source and contents first. For a trusted copy, [unblock that file only](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/unblock-file) with `Unblock-File -LiteralPath .\install.ps1`. Respect administrator policy. No global policy change is necessary.

If `help` works from PowerShell but the app is unavailable in Codex, check permissions to run the local client in your desktop environment. Keep authorization data outside the project.

## From the command line

Open PowerShell in your project folder. Use `--session-id` if more than one chat has the same title. A chat may be bound to only one project at a time.

```powershell
$client = Join-Path $env:USERPROFILE '.local\bin\harness-chat.cmd'
$project = (Get-Location).Path
& $client bind --chat 'Review' --project $project
& $client status --project $project
```

**The next command sends text to the configured model.** Review your UTF-8 file first. Provider charges may apply.

```powershell
$id = [guid]::NewGuid().ToString()
& $client send --project $project --prompt-file '.\question.txt' --request-id $id
```

Read each JSON line. After `accepted`, look for `completed`. If you see `pending` or lose the connection, reuse the same request ID to check progress.

```powershell
& $client wait --project $project --run $id
```

## Privacy and removal

The plugin runs inside Harness. The local connection secret, project bindings, backup, prompts and replies are stored in the user's private `%USERPROFILE%\.codex\deepseek-harness` directory. Protect that directory and keep it out of issue reports. Harness applies its own model and tool permissions. See [SECURITY.md](SECURITY.md).

To disable the plugin, quit Harness, remove only the marked block from `# BEGIN deepseek-harness-skill` through `# END deepseek-harness-skill` in the desktop patch and restart Harness. You can then remove the installed `.local\bin\harness-chat.cmd` and `.codex\skills\deepseek-harness` under your home directory. Keep your separate local history and backup private.

## Development

Run on Windows with Node.js 24 or newer. Tests use synthetic messages, a fake host and a temporary profile.

```powershell
node --test tests/core.test.cjs tests/bridge.test.cjs
.\tests\install.test.ps1
```

For bug reports, include versions, sanitized reproduction steps and expected behavior. Leave out personal paths, chat contents and identifiers.
