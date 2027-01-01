# Local bridge and recovery

The desktop plugin asks the running Harness host for its own loopback entry and records it in the private per-user state directory. The client accepts HTTP on 127.0.0.1 only and checks the redirect origin and path before opening the local WebSocket. The adapter depends on Harness internals. Desktop updates can change them.

The client uses a limited set of session methods. It serializes its own sends to the same session through a Windows named pipe. Manual typing in Harness remains possible. An answer must match the request ID and turn. The client never substitutes the newest answer when it cannot find a match.

## Routing

`ensure` returns the verified session and a `created` flag. It provisions the default discussion chat only when no binding exists. A private append-only journal, `routes-v3.jsonl`, records a random planned session ID and the role before creation. On ambiguous delivery, the next request can recover the same visible ID with the expected name and folder. If these do not match, inspect Harness before continuing. Never silently adopt a different chat. Named pipes serialize binding operations and per-session sends.

## Command results

Each stdout line is one JSON object except for help. The sending command can emit several lines.

| Status | Next step |
|---|---|
| `accepted` | Keep the request ID. Wait for the next line. |
| `completed` | The turn finished and the answer was saved. Check its content. |
| `pending` | Call `wait --run ID` with the same project. |
| `input-required` | Review the request in the desktop app. |
| `not-confirmed` | Verify delivery in the selected chat before considering a new request. |
| `ended` | Check the completion reason. A stopped or failed turn can contain partial text. |
| `error` | Check the desktop app, binding and arguments. Never automatically resend. |

A timeout stops observation only. The default wait is 90 seconds, configurable from 0 to 600. When repeating an existing ID with identical input, the client checks the original request. Keep the same binding during recovery. Use a fresh ID only for a new question.

## Storage

Everything below is private. Do not copy it into a repository, prompt, screenshot or bug report.

- `%USERPROFILE%\.codex\deepseek-harness\connection.json` contains a local authorization secret. Check only the `state` field of `adapter-status.json` when troubleshooting. The expected state is `published`.
- `bindings.jsonl` contains project paths and chat identifiers. Rebinding appends a record and keeps the previous ones.
- `runs\<id>\` can include prompt, result, usage, answer and delivery metadata in plain text. Protect these files like the conversation itself.
- `desktop.before.yml` holds the previous Harness profile patch and may contain private configuration.

If the host is unavailable, quit Harness through the system tray and reopen it. Check the module block, application version and `list --chat`. Avoid opening private files for troubleshooting. For a profile that already has another integration, review its setup before making changes.
