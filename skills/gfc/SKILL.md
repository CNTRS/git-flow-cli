---
name: gfc
description: Manage Git branches safely using trunk, gitflow, or oneflow strategies via the gfc CLI with structured JSON output and atomic conflict recovery.
---

# Using `gfc` (`git-flow-cli`)

`gfc` manages local Git branching workflows (`trunk`, `gitflow`, `oneflow`) deterministically without prompts when `--json` is passed.

## Core Rules

1. **Always pass `--json`** on every `gfc` command so `stdout` is strictly valid JSON and no interactive prompts block execution.
2. **Start with `gfc status --json`** to check `initialized`, `strategy`, `currentBranch`, `workType`, `isDirty`, `pendingFlow`, `staleFlow`, and `recommendedAction`.
3. **Discover exact schemas dynamically** with `gfc --describe` before assuming flags or response shapes.
4. **Never bypass `gfc` conflicts with raw `git merge`/`git branch -D`.** On exit code `2` (`CONFLICT`):
   - Resolve the files listed in `conflictedFiles`.
   - Stage them with `git add <files>`.
   - Run `gfc continue --json` (repeat if another merge step conflicts, such as Gitflow's back-merge into `develop`).
5. **Use `gfc abort --json`** to cleanly roll back an in-progress or stale flow (it restores snapshot SHAs, deletes created tags, checks out `originalBranch`, and removes `gfc-state`).
6. **Commit tracked changes first**: `start`, `sync`, and `finish` require a clean working tree (`DIRTY_WORKING_TREE` on exit code `1`).
7. **Sync active work branches safely with `gfc sync --json`**: merges upstream changes from the strategy source branch (`release/*` syncs from `main` in `gitflow`). Pass `--pull` and/or `--pull-source` only when remote synchronization with `origin` is explicitly desired.
8. **Use `--squash` (and optional `-m "<commit message>"`) on `finish` when a single linear commit is desired**: supported on all `trunk` and `oneflow` finishes and on `gitflow` `feature finish` (`gitflow` `release`/`hotfix` preserve `--no-ff` merge ancestry and reject explicit `--squash` with `UNSUPPORTED_WORK_TYPE`). Pass `--no-squash` to override `"squashOnFinish": true` in `.gfc.json`.

## Standard Workflow

```bash
gfc --describe
gfc status --json
gfc init --strategy trunk --json        # only if initialized is false
gfc feature start auth-jwt --json
# edit, test, git add, git commit
gfc sync --json                         # optional: sync from source branch (exit 0 or 2)
gfc feature finish --json               # exit 0 (done) or 2 (conflict); add --squash [-m "..."] if desired
```

For the full command table, strategy matrix, error catalog, and JSON examples, read [references/COMMANDS.md](references/COMMANDS.md).
