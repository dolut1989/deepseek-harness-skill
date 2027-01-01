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

## Continuations

Before a fresh send or automatically routed document preparation the client checks projected context pressure. At 85% on an idle managed session it opens the next numbered session for the same project and role. A changed default model, missing session or unexpected title blocks the handoff. No estimate is invented if the host omits pressure. Retry and wait commands still refer to the original request. A manual bind and explicitly addressed jobs keep their destinations. The selected Codex thread is unaffected.

For ongoing discussions, distill approved decisions instead of copying chat logs. Choose an exact, non-sensitive check phrase that matters to the next task. Save a project-relative UTF-8 JSON file outside version control, for example

```json
{"decisions":"The sample label is Indigo.","keyFact":"Indigo","constraints":"Use synthetic inputs only.","next":"Check the sample label."}
```

Add `--handoff-file approved.json` to an authorized `harness-chat send`. This includes the brief in that request. Store one line per field, at most 4096 bytes in total. The latest accepted brief may accompany the first send to the direct successor for the same Codex thread within seven days. Refresh the brief when a decision changes. Omit unapproved information. Never supply another thread's notes for blind review. The previous chat remains accessible. For document work, fresh tickets revalidate sources and quotes. Document prompts never include free-form chat history.

### Reversible retention

A new managed send or document preparation in the same project checks superseded automatic sessions. No background process runs. Old chats qualify only after 90 days since both last activity and rollover. A discussion requires a delivered brief, a completed reply without tools and an echoed keyFact in the successor. This checks transport and a phrase, not completeness. For analyst and editor sessions a successfully validated document response in the successor is required. Review unresolved items locally before approving a brief. Unverified transfers appear as `needs-review` once due. Keep sensitive or unfinished sessions pinned in Harness.

Manual destinations, independent reviewers, changed, busy, pinned and missing sessions, those with children, unknown state and restored chats are excluded. The host can also reject archival if activity is ongoing. The adapter only requests a single reversible archive, never a forced stop. Use `harness-chat archive-preview` in the project for the local record and `harness-chat restore --session-id ID` to recover an archived chat. Restoration leaves the current binding untouched. You can also use the Harness archive UI. Archiving hides a conversation from the active list and preserves its history.
