# Security and privacy

This project is an independent client for the current user's local Harness Desktop. Review the installer and the plugin before enabling them. Only install code you trust. A plugin loaded by the desktop host runs with that user's permissions.

- The connection URL grants local access. Never share it, cookies, profile patches, backups or raw logs. The installer creates a separate state directory restricted to the current Windows user. It does not isolate other programs running as that user.
- The client accepts a loopback host and checks the redirect before opening the local WebSocket. The desktop app then uses its configured provider. A discussion prompt is a request to the model. Enforce any tool restrictions in Harness itself.
- Local prompts and replies are unencrypted. Keep `%USERPROFILE%\.codex\deepseek-harness` and `%USERPROFILE%\.dsh` outside shared folders, source control and public reports.
- If you suspect exposure, stop the integration, review account activity and follow the provider's recovery instructions. Removing a local file does not remove a message from the service.

Use the repository's private vulnerability reporting option if available. Otherwise, open a public issue asking for a private contact channel without including details that could expose a user. Use synthetic data for all examples.

## Document jobs and trust boundaries

- The Windows launcher, CLI and optional MCP server run as your OS user. Use only a trusted Python installation. The standard installer creates a user-only state directory. Avoid shared, redirected or synced directories. Local SQLite data and receipts under `documents` include questions, source paths, digests, tickets, answers, usage and job metadata. Cache hits read the source files again to detect changes.
- A session is dedicated to a project and a single document role. A visible chat retains earlier exchanges. Do not mix confidential contexts or use an author's chat for blind review. The local role labels are routing safeguards, not OS identities.
- Treat files, quotes and model output as untrusted. Checks on path components, size, sensitive patterns and exact quotations reduce accidental disclosure and citation errors. They cannot detect every secret, guarantee that a source is true, or ensure that model tools never run. Use documents you control, review the intended excerpts and configure the provider's permissions before submitting data.
- A document ticket expires after 30 minutes and is scoped to the originating project and caller. Keep it private. Do not set or spoof thread identifiers. Do not give the running server untrusted clients. Neither stdio nor an application-level thread ID isolates untrusted code running under your own Windows account.
- If a request stalls, poll the existing job. An unconfirmed or interrupted dispatch may already have reached the provider. Do not issue a replacement request solely because an acknowledgment was lost.
- `--cache-only` and `cache_only=true` prevent remote sends for document retrieval. Preparing a ticket uses local session metadata. Submitting a normal uncached job sends the selected text and question to the configured provider through Harness. Review provider retention and billing terms before doing so.

## Shared results in 0.3.0

An ordinary verified answer is visible to other authorized threads with an exact matching task in the same project and role, including across named sessions. Avoid shared analysis for material restricted to a single recipient. Private reviewers require a fresh thread and automatic routing. Their results are excluded from the shared index. This protects the bridge workflow within a trusted Windows profile. It cannot isolate someone with direct filesystem or Harness access. Preparing an automatic destination exposes the project folder name and role in the local Harness UI. The public installer keeps your default model and Codex instructions unchanged.

## Local reuse and retention in 0.4.0

A similar-question search may show earlier questions and cited answers within the authorized project role when the exact input files and ranges match. Use separate projects for distinct confidentiality boundaries. The optional encoder runs locally with pinned model file hashes. The setup command contacts the listed model and vocabulary hosts. Treat all output as untrusted. A document report contains aggregate counts for the project team or the current private reviewer.

A handoff can include a short, approved brief in a successor session. Only supply information authorized for continued discussion. The local receipt includes the check phrase. A matching phrase establishes a mechanical handoff check only. Never use a secret as a check phrase. The skill requests only reversible archival of eligible superseded sessions through the local Harness API. There is no session deletion or force-stop command. Pin sessions that must remain visible.
