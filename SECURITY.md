# Security and privacy

This project is an independent client for the current user's local Harness Desktop. Review the installer and the plugin before enabling them. Only install code you trust. A plugin loaded by the desktop host runs with that user's permissions.

- The connection URL grants local access. Never share it, cookies, profile patches, backups or raw logs. The installer creates a separate state directory restricted to the current Windows user. It does not isolate other programs running as that user.
- The client accepts a loopback host and checks the redirect before opening the local WebSocket. The desktop app then uses its configured provider. A discussion prompt is a request to the model. Enforce any tool restrictions in Harness itself.
- Local prompts and replies are unencrypted. Keep `%USERPROFILE%\.codex\deepseek-harness` and `%USERPROFILE%\.dsh` outside shared folders, source control and public reports.
- If you suspect exposure, stop the integration, review account activity and follow the provider's recovery instructions. Removing a local file does not remove a message from the service.

Use the repository's private vulnerability reporting option if available. Otherwise, open a public issue asking for a private contact channel without including details that could expose a user. Use synthetic data for all examples.
