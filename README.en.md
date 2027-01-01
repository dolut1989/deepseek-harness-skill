# DeepSeek Harness for Codex

[![Windows checks](https://github.com/dolut1989/deepseek-harness-skill/actions/workflows/test.yml/badge.svg)](https://github.com/dolut1989/deepseek-harness-skill/actions/workflows/test.yml) · [Download ZIP](https://github.com/dolut1989/deepseek-harness-skill/releases/latest) · [Русский](README.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE)

## Version 0.4.0

- Local semantic suggestions show up to three related questions with checked citations. They never substitute for exact matches.
- Recheck only changed Markdown sections and their declared dependents. The first run analyzes each section separately.
- At 85% context pressure a managed Harness chat continues in a new visible session. Codex stays in the same thread. Only an authorized brief can carry decisions forward.
- `codex-deepseek.ps1 report --html` separates provider usage, text estimates and optional paired Codex measurements for document jobs.
- On a later project request, archive eligible superseded sessions after 90 idle days. Preview with `harness-chat archive-preview` and restore with `harness-chat restore --session-id ID`. No deletion or background service.

[Local model and commands](skills/deepseek-harness/references/documents.md#smart-reuse) · [Continuations and archive safeguards](skills/deepseek-harness/references/protocol.md#continuations)

## Project chats

The skill creates and binds a visible Harness Desktop chat on first use from a Windows project root. Run `harness-chat ensure` to do so without sending a prompt. Existing bindings take priority. Missing or renamed destinations stop the request.

Document jobs automatically select an analyst or editor session. Ordinary Codex threads in the same project reuse matching verified results with separate tickets. Start each blind check in a fresh Codex thread with `--role reviewer`. Reviewers get separate sessions and private caches. Version 0.3.0 exact results remain compatible. Older answers stay private. See [Document analysis](skills/deepseek-harness/references/documents.md).

| Mode | Try asking Codex | Expected result |
|---|---|---|
| Discussion | “In the Review chat, ask DeepSeek if retrying my example could duplicate a request. Share only the example.” | A second opinion in the chosen chat |
| Document analysis | “Compare lines 10–45 and 70–95 of docs/spec.md. I authorize sending these lines to Review. Cite conflicting deadlines.” | A short answer with exact quotes and source line numbers |
| Local reuse | “Retrieve the same analysis from the local cache only. Do not send anything on a miss.” | A saved result or `cache-miss` without another model call |

Local code reads the selected ranges so Codex can work with a compact result and up to four verified quotes. The local result store is independent of provider prefix caching. Actual savings vary by task.

## Windows setup

Use PowerShell 5.1 or 7, Codex with its default `%USERPROFILE%\.codex\skills` directory and Harness Desktop under `%LOCALAPPDATA%\Programs\DeepSeek Harness`. Open Harness, sign in and choose a direct DeepSeek default model for new sessions. The installer expects an existing YAML list in `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`.

Bound chat messages use the runtime bundled with Harness. Install **Python 3.13+** with `python.exe` on PATH for pinned sessions, document checks and local reuse. The optional MCP setup is separate. The installer neither downloads packages nor edits Codex configuration.

1. Extract the [latest release](https://github.com/dolut1989/deepseek-harness-skill/releases/latest) and inspect [install.ps1](install.ps1) and the [desktop plugin](skills/deepseek-harness/scripts/discovery.mjs).
2. Quit Harness through the system tray. In the extracted directory, preview the paths before installing.

```powershell
.\install.ps1
.\install.ps1 -Install
```

3. Reopen Harness and start a fresh Codex chat in your project. These checks do not call a model.

```powershell
$client = Join-Path $env:USERPROFILE '.local\bin\harness-chat.cmd'
& $client help
& $client list --chat 'Review'
```

4. Ask Codex to use `$deepseek-harness`. Name the exact destination and material you authorize. If two titles match, check the project path and session ID.

### Upgrading from 0.1.0, 0.2.0 or 0.3.0

Run the preview in the newly extracted directory. Quit Harness before applying.

```powershell
.\install.ps1 -Upgrade
.\install.ps1 -Upgrade -Install
```

The installer verifies the original public files, backs up the previous skill files and preserves the profile, bindings and runs. It stops on local changes or collisions. Review any customized installation before merging updates.

## Checking results

- For discussion, wait for `completed`. After `accepted` or uncertain delivery, keep the same request ID. See [chat commands](skills/deepseek-harness/SKILL.md) and [protocol and recovery](skills/deepseek-harness/references/protocol.md).
- Document inputs support UTF-8 TXT, MD, CSV, TSV, JSON, JSONL, SRT and VTT. Select up to 12 sources of up to 16 MiB each. The combined request is capped at 1 MiB. Lines start at 1. Check quoted text in context before relying on a conclusion.
- Matching covers project, role, model, input hashes, ranges, rules and question. Tickets expire after 30 minutes. Prepare again in the same thread with Harness open to retrieve a matching result. Use `--cache-only` with a current ticket to prevent a remote call even on a miss. Look for `cached` and `remote_calls=0`. Free-form discussion is separate from document caching.
- [Document commands](skills/deepseek-harness/references/documents.md) · [Optional MCP setup and tests](DEVELOPMENT.md).

## Privacy and disabling

Provider charges may apply. Harness keeps chat history. Local connection details, project bindings, backups, answers and receipts live under `%USERPROFILE%\.codex\deepseek-harness`. This skill does not encrypt that store. Enforce tool restrictions in Harness and keep credentials, personal information and unapproved documents out of prompts and reports. Read [SECURITY.md](SECURITY.md).

If installation is blocked, inspect the archive and `Get-ExecutionPolicy -List`. Respect administrator policy. Never publish connection data for troubleshooting.

To disable, quit Harness, remove only the marked block from `# BEGIN deepseek-harness-skill` through `# END deepseek-harness-skill` in the profile patch, then reopen Harness. Set `enabled = false` under the optional MCP server's Codex configuration if applicable. History stays separate.

This independent project uses internal desktop interfaces that may change. Some local messages are in Russian. GitHub Actions tests use synthetic material without real accounts or provider requests.
