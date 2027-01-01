# `gfc` Command Reference

## Global Flags

| Flag         | Alias | Type    | Description                                                     |
| ------------ | ----- | ------- | --------------------------------------------------------------- |
| `--json`     | —     | boolean | Emit strictly valid JSON on `stdout` (implies non-interactive). |
| `--yes`      | `-y`  | boolean | Skip interactive prompts and use defaults.                      |
| `--describe` | —     | boolean | Print the full CLI API JSON Schema specification and exit `0`.  |
| `--version`  | `-V`  | boolean | Print package version and exit `0`.                             |

## Commands

| Command          | Args        | Flags                                                                                                          | Exit Codes    |
| ---------------- | ----------- | -------------------------------------------------------------------------------------------------------------- | ------------- |
| `init`           | —           | `--strategy <trunk\|gitflow\|oneflow>`, `--main <branch>`, `--develop <branch>`, `--keep-branches`, `--squash` | `0`, `1`      |
| `status`         | —           | —                                                                                                              | `0`, `1`      |
| `sync`           | —           | `--pull`, `--pull-source`                                                                                      | `0`, `1`, `2` |
| `continue`       | —           | —                                                                                                              | `0`, `1`, `2` |
| `abort`          | —           | —                                                                                                              | `0`, `1`      |
| `feature start`  | `<name>`    | —                                                                                                              | `0`, `1`      |
| `feature finish` | —           | `--keep`, `--squash`, `--no-squash`, `-m / --message <msg>`                                                    | `0`, `1`, `2` |
| `hotfix start`   | `<version>` | —                                                                                                              | `0`, `1`      |
| `hotfix finish`  | —           | `--keep`, `--squash`, `--no-squash`, `-m / --message <msg>`                                                    | `0`, `1`, `2` |
| `release start`  | `<version>` | —                                                                                                              | `0`, `1`      |
| `release finish` | —           | `--keep`, `--squash`, `--no-squash`, `-m / --message <msg>`                                                    | `0`, `1`, `2` |

## Strategy Matrix

| Strategy  | Work Type | Base Branch (`start`) | Sync Source (`sync`) | Finish Steps                                                            | Tag                    |
| --------- | --------- | --------------------- | -------------------- | ----------------------------------------------------------------------- | ---------------------- |
| `trunk`   | `feature` | `main`                | `main`               | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                     |
| `trunk`   | `hotfix`  | `main`                | `main`               | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                     |
| `trunk`   | `release` | Unsupported           | —                    | Returns `UNSUPPORTED_WORK_TYPE`                                         | —                      |
| `gitflow` | `feature` | `develop`             | `develop`            | `MERGE(develop)` → `DELETE_LOCAL_BRANCH`                                | No                     |
| `gitflow` | `release` | `develop`             | `main`               | `MERGE(main)` → `CREATE_TAG` → `MERGE(develop)` → `DELETE_LOCAL_BRANCH` | `<tagPrefix><version>` |
| `gitflow` | `hotfix`  | `main`                | `main`               | `MERGE(main)` → `CREATE_TAG` → `MERGE(develop)` → `DELETE_LOCAL_BRANCH` | `<tagPrefix><version>` |
| `oneflow` | `feature` | `main`                | `main`               | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                     |
| `oneflow` | `release` | `main`                | `main`               | `MERGE(main)` → `CREATE_TAG` → `DELETE_LOCAL_BRANCH`                    | `<tagPrefix><version>` |
| `oneflow` | `hotfix`  | `main`                | `main`               | `MERGE(main)` → `CREATE_TAG` → `DELETE_LOCAL_BRANCH`                    | `<tagPrefix><version>` |

`DELETE_LOCAL_BRANCH` is omitted when `deleteBranchOnFinish: false` in `.gfc.json` or when `--keep` is passed.
Pass `--squash` (or set `"squashOnFinish": true` in `.gfc.json`; override per run with `--no-squash`) to collapse branch commits into a single commit on `finish` using `-m "<message>"` (or an automatic clean default that preserves single-commit messages and summarizes multi-commit subjects while ignoring intermediate `gfc sync` merges). In `gitflow`, `release` and `hotfix` always use `--no-ff` merges to preserve `main ↔ develop` ancestry (passing `--squash` explicitly on them returns `UNSUPPORTED_WORK_TYPE`).
`gfc sync` is local-first by default; pass `--pull` to fetch `origin` and merge `origin/<currentBranch>` first (when present), and `--pull-source` to fast-forward the local source branch from `origin` without switching branches.

## Error Codes (`exitCode: 1`)

- `NOT_A_GIT_REPO` — Current directory is not inside a Git repository.
- `NOT_INITIALIZED` — `.gfc.json` is missing from repository root.
- `INVALID_CONFIG` — `.gfc.json` is malformed JSON or violates the strategy Zod schema.
- `DIRTY_WORKING_TREE` — Uncommitted tracked changes exist before `start` or `finish`.
- `FLOW_IN_PROGRESS` — A pending `gfc-state` file already exists.
- `NO_FLOW_IN_PROGRESS` — `continue` or `abort` invoked without an active flow.
- `STALE_FLOW_STATE` — Orphaned or invalid `gfc-state` (e.g., manual `git merge --abort`).
- `BRANCH_ALREADY_EXISTS` — Branch to create already exists locally.
- `BRANCH_NOT_FOUND` — Required base or target branch does not exist.
- `BRANCH_TYPE_MISMATCH` — Current branch does not match the `finish` work type.
- `UNSUPPORTED_WORK_TYPE` — Active strategy does not support the requested work type.
- `INVALID_BRANCH_NAME` — Branch name rejected by `git check-ref-format --branch`.
- `MISSING_REQUIRED_ARGUMENT` — Required argument or flag missing in non-interactive mode.
- `GIT_COMMAND_FAILED` — Unexpected Git subprocess error.

## JSON Response Examples

### Exit Code `0` (`SUCCESS`)

```json
{
  "status": "SUCCESS",
  "exitCode": 0,
  "action": "FEATURE_FINISH",
  "currentBranch": "main",
  "deletedBranch": "feature/auth-jwt",
  "message": "Merged 'feature/auth-jwt' into 'main' and deleted local branch 'feature/auth-jwt'."
}
```

### Exit Code `1` (`ERROR`)

```json
{
  "status": "ERROR",
  "exitCode": 1,
  "errorCode": "BRANCH_TYPE_MISMATCH",
  "message": "Current branch 'feature/auth-jwt' is not a 'release' branch.",
  "recommendedAction": "gfc feature finish --json"
}
```

### Exit Code `2` (`CONFLICT`)

```json
{
  "status": "CONFLICT",
  "exitCode": 2,
  "action": "HOTFIX_FINISH",
  "pendingStateFile": ".git/gfc-state",
  "conflictedFiles": ["src/auth.ts", "package.json"],
  "completedSteps": ["MERGE:main", "CREATE_TAG:v1.2.1"],
  "remainingSteps": ["MERGE:develop", "DELETE_LOCAL_BRANCH:hotfix/1.2.1"],
  "message": "Merge conflicts detected while merging into 'develop'. Resolve conflicts, stage files, and run 'gfc continue --json'.",
  "recommendedAction": "gfc continue --json"
}
```
