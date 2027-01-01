# gfc — AI Agent Quick Reference

`gfc` (`git-flow-cli`) is a local-first branch strategy CLI (`trunk`, `gitflow`, `oneflow`). Always invoke it with `--json` when operating as an AI agent.

## Agent Contract

- Pass `--json` on every command: `stdout` emits strictly valid JSON; prompts are disabled.
- Use `-y` / `--yes` when non-interactive defaults are desired without `--json`.
- Run `gfc --describe` to inspect the live JSON Schema specification for all commands, flags, exit codes, and error codes.
- Local-first: `gfc` never runs `fetch`, `pull`, or `push` automatically unless explicitly requested (e.g., `gfc sync --pull` / `--pull-source`).
- Exit codes:
  - `0` — `SUCCESS`
  - `1` — `ERROR` (see `errorCode` and optional `recommendedAction`)
  - `2` — `CONFLICT` (repository left in `MERGING` state with atomic `gfc-state`; resolve conflicts, `git add`, then run `gfc continue --json` or `gfc abort --json`)

## Commands

| Command              | Args        | Flags                                                                                                          | Exit Codes    |
| -------------------- | ----------- | -------------------------------------------------------------------------------------------------------------- | ------------- |
| `gfc init`           | —           | `--strategy <trunk\|gitflow\|oneflow>`, `--main <branch>`, `--develop <branch>`, `--keep-branches`, `--squash` | `0`, `1`      |
| `gfc status`         | —           | —                                                                                                              | `0`, `1`      |
| `gfc sync`           | —           | `--pull`, `--pull-source`                                                                                      | `0`, `1`, `2` |
| `gfc continue`       | —           | —                                                                                                              | `0`, `1`, `2` |
| `gfc abort`          | —           | —                                                                                                              | `0`, `1`      |
| `gfc feature start`  | `<name>`    | —                                                                                                              | `0`, `1`      |
| `gfc feature finish` | —           | `--keep`, `--squash`, `--no-squash`, `-m / --message <msg>`                                                    | `0`, `1`, `2` |
| `gfc hotfix start`   | `<version>` | —                                                                                                              | `0`, `1`      |
| `gfc hotfix finish`  | —           | `--keep`, `--squash`, `--no-squash`, `-m / --message <msg>`                                                    | `0`, `1`, `2` |
| `gfc release start`  | `<version>` | —                                                                                                              | `0`, `1`      |
| `gfc release finish` | —           | `--keep`, `--squash`, `--no-squash`, `-m / --message <msg>`                                                    | `0`, `1`, `2` |

Global flags: `--json`, `-y` / `--yes`, `--describe`, `--version`.

## Error Codes (`exitCode: 1`)

| `errorCode`                 | Meaning                                                                |
| --------------------------- | ---------------------------------------------------------------------- |
| `NOT_A_GIT_REPO`            | Current directory is not inside a Git repository.                      |
| `NOT_INITIALIZED`           | `.gfc.json` does not exist at the repository root.                     |
| `INVALID_CONFIG`            | `.gfc.json` is invalid JSON or fails the strategy schema.              |
| `DIRTY_WORKING_TREE`        | Tracked uncommitted changes exist before `start`/`finish`.             |
| `FLOW_IN_PROGRESS`          | A pending `gfc-state` flow already exists.                             |
| `NO_FLOW_IN_PROGRESS`       | `continue` or `abort` called with no active flow.                      |
| `STALE_FLOW_STATE`          | `gfc-state` is orphaned or corrupted (run `gfc abort --json`).         |
| `BRANCH_ALREADY_EXISTS`     | Target branch to create already exists.                                |
| `BRANCH_NOT_FOUND`          | Configured base or target branch does not exist.                       |
| `BRANCH_TYPE_MISMATCH`      | Current branch does not match the `finish` work type.                  |
| `UNSUPPORTED_WORK_TYPE`     | Strategy does not support that work type (e.g., `release` on `trunk`). |
| `INVALID_BRANCH_NAME`       | Branch name rejected by `git check-ref-format --branch`.               |
| `MISSING_REQUIRED_ARGUMENT` | Required argument or flag omitted in non-interactive mode.             |
| `GIT_COMMAND_FAILED`        | Unexpected Git command failure.                                        |

## Standard Agent Protocol

1. Discover live schema: `gfc --describe`
2. Inspect repository state: `gfc status --json`
3. If `initialized: false`, initialize strategy: `gfc init --strategy trunk --json`
4. Start work branch: `gfc feature start auth-jwt --json`
5. Make edits, stage, and commit tracked changes.
6. (Optional) Sync upstream changes from the strategy source branch into the active work branch: `gfc sync --json` (add `--pull` / `--pull-source` to fetch `origin` first).
7. Finish current branch: `gfc feature finish --json` (or `gfc feature finish --squash -m "feat: ..." --json` for a single linear commit; note that in `gitflow`, `release`/`hotfix` always use `--no-ff` merges to preserve `main ↔ develop` ancestry).
8. If `exitCode === 2` (`CONFLICT` on `sync`, `finish`, or `continue`):
   - Inspect `conflictedFiles` and resolve conflict markers.
   - Stage resolved files: `git add <files>`
   - Resume flow: `gfc continue --json` (repeat if a second merge conflicts, e.g., Gitflow `develop`).
9. To cancel and roll back all branch/tag changes: `gfc abort --json`

## Example Conflict Response (`exitCode: 2`)

```json
{
  "status": "CONFLICT",
  "exitCode": 2,
  "action": "HOTFIX_FINISH",
  "pendingStateFile": ".git/gfc-state",
  "conflictedFiles": ["src/auth.ts"],
  "completedSteps": ["MERGE:main", "CREATE_TAG:v1.2.1"],
  "remainingSteps": ["MERGE:develop", "DELETE_LOCAL_BRANCH:hotfix/1.2.1"],
  "message": "Merge conflicts detected while merging into 'develop'. Resolve conflicts, stage files, and run 'gfc continue --json'.",
  "recommendedAction": "gfc continue --json"
}
```
