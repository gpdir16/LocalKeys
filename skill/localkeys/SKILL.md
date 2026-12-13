---
name: localkeys
description: Store and inject project secrets from the LocalKeys vault. Use when a task needs an API key, token, environment variable, or other secret managed by LocalKeys, or when adding secrets to a project vault.
---

# LocalKeys

LocalKeys is a local encrypted vault with a CLI. The desktop app must be running and the vault must be unlocked. By default each CLI request shows an approval dialog in the app. If the user enables auto-approve for a project, requests for that project complete without a dialog.

## Commands

Ask the user for the project name, key name, and vault name when they are not clear from the task.

```bash
# List vaults
localkeys vaults

# List projects in the System vault
localkeys list

# List projects in a named vault
localkeys --vault=<vault> list

# Read a secret
localkeys get <project> <key>

# Write a secret
localkeys set <project> <key> <value>

# Run a command with every secret in the project as environment variables
localkeys run --project=<project> -- <command>

# Run with a named vault
localkeys --vault=<vault> run --project=<project> -- <command>
```

`localkeys get` prints JSON with `value` and `expiresAt`. Use the `value` field as the secret. Check `expiresAt` before relying on it.

## Behavior

- The default vault is `System`. Pass `--vault=<name>` for another vault.
- `list`, `get`, `set`, and `run` require an unlocked vault.
- `set` and `run` wait for user approval in the desktop app unless the project has auto-approve enabled.
- The user can enable or disable auto-approve per project from the project menu on the LocalKeys dashboard.
- The app records every request in its logs.

## When approval is blocked

If a command returns `Access denied`, the user declined the dialog or the dialog timed out. Ask the user to approve the request or to enable auto-approve for that project in the LocalKeys dashboard.

If a command returns `LocalKeys app is not running`, ask the user to start the LocalKeys desktop app and unlock the vault.
