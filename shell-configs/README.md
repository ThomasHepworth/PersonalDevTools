## Shell configurations

A collection of shell configurations, including `.zshrc`, WezTerm, Powerlevel10k, aliases,
functions, and VS Code agent sandbox setup.

## Syncing

Copy the repository configuration to the local shell configuration:

```bash
cd shell-configs
./sync_configs.sh copy_to_local
```

This syncs `shell-configs/shell/` to `~/shell/`, including the
`vscode-sandbox/` helper.

## Portable VS Code sandbox setup

The sandbox configuration is split into two parts:

- `shell/vscode-sandbox/baseline.json` is committed and contains no local paths.
- `~/.config/personal-dev-tools/vscode-sandbox-paths.json` is private, local-only configuration.

Initialise the private policy:

```bash
source ~/shell/load.sh
setup_vscode_sandbox init
```

Replace every placeholder in the generated file:

```json
{
  "readonlyPaths": [
    "<READ_ONLY_PATH_1>"
  ],
  "readwritePaths": [
    "<READ_WRITE_PATH_1>"
  ],
  "deniedPaths": [
    "<DENIED_PATH_1>",
    "<SENSITIVE_PERSONAL_PATH_1>"
  ]
}
```

Use absolute paths or paths beginning with `~/`. Do not commit the private policy.

Check and apply:

```bash
setup_vscode_sandbox check
setup_vscode_sandbox apply
```

`check` is a dry run. `apply` backs up the current VS Code settings under
`~/.config/personal-dev-tools/backups/`, merges the managed sandbox keys, and leaves unrelated
settings unchanged. Restart VS Code and run `/sandbox policy` after applying.

Use `VSCODE_SANDBOX_POLICY` to select a different private policy file and
`VSCODE_SANDBOX_TOOL` to point at a checkout without copying it to `~/shell`.
`VSCODE_SANDBOX_BACKUP_DIR` can override the private backup location.

### Agent worktrees

The baseline defaults new projects in the Agents window to **New Worktree** and enables the
worktree picker in the editor Chat view on supported VS Code Insiders builds. VS Code remembers
the selection for existing projects: choose **New Worktree** and your base branch (such as
`main`) when starting a session. VS Code creates the worktree and starts the session in it;
running `cd` in an existing session does not change its sandbox policy.

Remove any old private path grants for the checkout parent, the directory containing all sibling
worktrees, or shared Git metadata. The active worktree is the workspace; it does not need a
blanket path grant. Other approved paths still apply. In the new session, run `/sandbox policy`
to check that the original checkout and siblings aren't granted access, and check the working
directory and branch before committing. A Git worktree shares Git metadata; for stronger
isolation, use an independent clone in a Dev Container.

### Access modes

- `readonlyPaths`: read access, no writes.
- `readwritePaths`: read and write access. VS Code does not provide a true write-only sandbox mode.
- `deniedPaths`: no agent process access.

If a path must be writable but not readable, the agent sandbox cannot express that boundary.
Use a separate service, broker, or container with a dedicated write-only interface instead.

The committed baseline enables sandboxing, disables unsandboxed commands and MCP, requires
manual approvals, protects sensitive edit targets, allows only the listed documentation/package/
GitHub/DuckDB domains, and leaves Git and GitHub CLI credential proxying enabled.

AWS service domains are not on the allowlist. The three standard AWS session variables have
no injection hosts, so applying the baseline replaces older AWS injection rules. This is not
a general environment scrubber: start VS Code without AWS credentials in its environment and
include `~/.aws` in your private `deniedPaths`. Run AWS benchmarks that need credentials from a
trusted terminal outside the agent after verifying the expected AWS account and role.
