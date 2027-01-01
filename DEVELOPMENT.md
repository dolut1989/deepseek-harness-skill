# Optional MCP setup and developer checks

Use the CLI alone for all three modes. The optional stdio server lets Codex call `status` and `analyze` with pre-approved document tickets. The server cannot select files or submit arbitrary questions. Python 3.13 on Windows is the tested runtime.

## MCP

After installing the skill, choose an unused virtual environment path and check that another tool has not already registered the name `deepseek_bridge`. The following setup installs the MCP SDK from PyPI, then registers the server in Codex. The CLI continues to work separately.

```powershell
$envDir = Join-Path $env:USERPROFILE '.codex\deepseek-harness\mcp-env'
$server = Join-Path $env:USERPROFILE '.codex\skills\deepseek-harness\scripts\server.py'
if (Test-Path -LiteralPath $envDir) { throw 'Choose a new environment directory.' }
python -m venv $envDir
if ($LASTEXITCODE) { throw 'Could not create environment' }
$py = Join-Path $envDir 'Scripts\python.exe'
& $py -m pip install --only-binary=:all: 'mcp==2.3.0'
if ($LASTEXITCODE) { throw 'SDK installation failed' }
codex mcp add deepseek_bridge -- $py -I -B -X utf8 $server
codex mcp get deepseek_bridge
```

Open a fresh Codex chat in the project root and call `status`. Use `analyze` with a ticket from [prepare](skills/deepseek-harness/references/documents.md). MCP requires a matching caller thread in request metadata. A missing identity returns `recipient-required`. The CLI uses the identity provided by Codex. Do not copy credentials, hard-code a caller identity, pass tickets between chats or change the project's binding to bypass an error.

## Offline checks

From the repository root on Windows with Node.js 24 and Python 3.13, run the following tests. Harness and an account are unnecessary. Use a disposable test directory for TEMP and TMP. Set `HARNESS_KEEP_FIXTURES=1` to retain the original Windows and Node test profiles. Python tests keep their synthetic fixtures in the temporary directory.

```powershell
node --test tests/core.test.cjs tests/bridge.test.cjs tests/transport.test.cjs tests/routes.test.cjs
python -I -B -X utf8 tests/documents_test.py
.\tests\install.test.ps1
```

To test migration, pass a separate extracted, trusted copy of tag v0.1.0, v0.2.0 or v0.3.0 to `.\tests\upgrade.test.ps1 -Previous <directory>`. The test runs that copy's installer in a temporary profile. For an MCP check after SDK installation run `& $py -I -B -X utf8 tests/mcp_smoke.py`. It checks scoped access, shared hits and cache-only misses over stdio with a temporary home. None of these tests verify a live provider's model accuracy or current subscription costs.

## Public package layout

- `install.ps1` installs one Codex skill and two launchers. It creates a private state directory during a fresh install and preserves it on upgrade.
- `api.cjs`, `core.cjs`, `cli.cjs` `routes.cjs` and `discovery.mjs` implement local desktop access, bindings, request correlation and the bound chat CLI.
- `transport.cjs` and `discuss.py` make one-off requests by exact ID without rebinding the project.
- `bridge.py` prepares bounded excerpts, verifies source lines, stores job results and reports usage. `server.py` exposes the optional MCP interface.
