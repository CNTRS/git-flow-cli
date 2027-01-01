# `gfc` (`git-flow-cli`)

[![CI](https://github.com/CNTRS/git-flow-cli/actions/workflows/ci.yml/badge.svg)](https://github.com/CNTRS/git-flow-cli/actions/workflows/ci.yml)
[![Website](https://github.com/CNTRS/git-flow-cli/actions/workflows/deploy-website.yml/badge.svg)](https://cntrs.github.io/git-flow-cli/)

**A local-first CLI tool for branch strategy management built for humans and AI agents.**

`gfc` abstracts Git branching workflows (_Trunk-Based_, _Gitflow_, and _Oneflow_) into deterministic semantic commands. In a TTY it provides an interactive TUI powered by `@clack/prompts`; in automation or with `--json` / `-y`, it runs non-interactively with strict JSON output and atomic conflict recovery.

## Requirements

- **Node.js** `>= 24.0.0`
- **Git**

## Installation

### Standalone Native Binary (Recommended)

Install on **Linux (glibc/musl, including WSL)** or **macOS (Apple Silicon / Intel)** with mandatory SHA-256 verification:

```bash
curl -fsSL https://cntrs.github.io/git-flow-cli/install.sh | sh
```

On **Windows (native)**, download `gfc-win32-x64.zip` from [GitHub Releases](https://github.com/CNTRS/git-flow-cli/releases) and verify it against `checksums.txt`.

### Package Managers

```bash
# With npm
npm install -g git-flow-cli

# With bun
bun add -g git-flow-cli
```

Or build and install locally from source:

```bash
bun install
bun run build
npm pack
npm install -g ./git-flow-cli-0.2.0.tgz

# Or compile a standalone native binary (bin/gfc)
bun run build:bin
```

## Quick Start

### Human Mode (Interactive TUI)

```bash
gfc init
gfc status
gfc feature start auth-jwt
# make changes and commit
gfc sync
gfc feature finish
```

### AI Agent / CI Mode (Non-Interactive JSON)

```bash
gfc --describe
gfc status --json
gfc init --strategy trunk --json
gfc feature start auth-jwt --json
# edit, stage, and commit tracked changes
gfc sync --json
gfc feature finish --json
```

When `--json` is passed, `stdout` emits **exclusively** valid JSON. Non-interactive mode activates automatically when `--json`, `-y`/`--yes`, `CI=true`, or non-TTY `stdin`/`stdout` is detected.

## Supported Strategies

Configuration is stored in `.gfc.json` at the repository root and validated with Zod v4.

| Strategy  | Work Type | Base Branch (`start`) | Sync Source (`sync`) | Finish Steps                                                            | Tag                    |
| --------- | --------- | --------------------- | -------------------- | ----------------------------------------------------------------------- | ---------------------- |
| `trunk`   | `feature` | `main`                | `main`               | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                     |
| `trunk`   | `hotfix`  | `main`                | `main`               | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                     |
| `trunk`   | `release` | Unsupported           | —                    | `UNSUPPORTED_WORK_TYPE`                                                 | —                      |
| `gitflow` | `feature` | `develop`             | `develop`            | `MERGE(develop)` → `DELETE_LOCAL_BRANCH`                                | No                     |
| `gitflow` | `release` | `develop`             | `main`               | `MERGE(main)` → `CREATE_TAG` → `MERGE(develop)` → `DELETE_LOCAL_BRANCH` | `<tagPrefix><version>` |
| `gitflow` | `hotfix`  | `main`                | `main`               | `MERGE(main)` → `CREATE_TAG` → `MERGE(develop)` → `DELETE_LOCAL_BRANCH` | `<tagPrefix><version>` |
| `oneflow` | `feature` | `main`                | `main`               | `MERGE(main)` → `DELETE_LOCAL_BRANCH`                                   | No                     |
| `oneflow` | `release` | `main`                | `main`               | `MERGE(main)` → `CREATE_TAG` → `DELETE_LOCAL_BRANCH`                    | `<tagPrefix><version>` |
| `oneflow` | `hotfix`  | `main`                | `main`               | `MERGE(main)` → `CREATE_TAG` → `DELETE_LOCAL_BRANCH`                    | `<tagPrefix><version>` |

Pass `--keep` on `finish` (or set `"deleteBranchOnFinish": false` in `.gfc.json`) to preserve the local branch.
Pass `--squash` on `finish` (or set `"squashOnFinish": true` in `.gfc.json`, overridable per run with `--no-squash`) and optional `-m "<message>"` to collapse a branch into a single linear commit (`gitflow` `release`/`hotfix` preserve `--no-ff` merge ancestry automatically).
On `gfc sync`, pass `--pull` to fetch `origin` and merge remote changes for the active work branch first, and `--pull-source` to fast-forward the local source branch from `origin` without switching branches.

## Conflict Handling (`continue` / `abort`)

`gfc` operates **local-first** (no automatic `fetch`, `pull`, or `push`). When a merge conflicts during `finish` or `continue`:

1. `gfc` persists flow state atomically via `git rev-parse --git-path gfc-state` (worktree-safe).
2. The command exits with code **`2`** (`CONFLICT`) and reports `conflictedFiles`, `completedSteps`, and `remainingSteps`.
3. Resolve the conflicts, stage the files with `git add <files>`, and run:

```bash
gfc continue --json
```

To cancel the entire flow and roll back every modified branch and created tag to its snapshot SHA:

```bash
gfc abort --json
```

Exit codes: `0` (`SUCCESS`), `1` (`ERROR`), `2` (`CONFLICT`).

## AI Agent Integration

- **Dynamic API schema:** `gfc --describe` outputs the live JSON Schema specification for all commands, flags, exit codes, and error codes.
- **Quick reference:** [AI.md](AI.md) provides a compact, frontmatter-free reference for agent sessions.
- **Agent Skill:** [skills/gfc/SKILL.md](skills/gfc/SKILL.md) (with [skills/gfc/references/COMMANDS.md](skills/gfc/references/COMMANDS.md)) follows the [Agent Skills](https://agentskills.io/specification) format.

## Development

```bash
bun install              # Install dependencies
bun run build            # Bundle dist/cli.js for Node.js/npm with bun build
bun run build:bin        # Compile standalone native binary at bin/gfc
bun run typecheck        # Type-check src/ (Node types) and workspace with TypeScript
bun run lint             # Check lint and formatting rules with oxlint and oxfmt
bun run test             # Run all test suites with bun test
bun run test:unit        # Run unit tests
bun run test:integration # Run infrastructure and CLI smoke tests
bun run test:e2e         # Run end-to-end Git strategy tests
bun run test:contract    # Run agentic contract and anti-drift tests
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design and implementation plan.

## Roadmap

Planned milestones in priority order (see section 10 of [ARCHITECTURE.md](ARCHITECTURE.md#10-roadmap-y-siguientes-iteraciones) for scope, value, effort, risk, and dependencies):

- [x] **GitHub Actions CI** — Continuous validation workflow (`typecheck`, `oxlint`, `oxfmt --check`, `build`, `build:bin`, and `bun test`).
- [x] **Static Website with Astro** — `website/` workspace with dual Human/Agent landing page, strategy & AI contract docs, and static asset hosting.
- [x] **Native Binaries CD & `install.sh`** — Cross-platform `bun build --compile` binaries published to GitHub Releases with SHA-256 checksums and `install.sh`.
- [x] **Source Branch Synchronization (`gfc sync`, merge mode + opt-in `--pull` / `--pull-source`)** — Strategy-aware upstream sync (`planSync`, including `release ← main` in Gitflow), checkout-free remote source fast-forward, `upToDate` fast-path, and full conflict recovery via `gfc-state`, `snapshots`, `gfc continue`, and `gfc abort`.
- [x] **`finish --squash` Integration** — Squash merge support in `StepRunner` (`--squash` / `--no-squash` / `-m`, `.gfc.json` `squashOnFinish` default, smart `--no-merges` commit messages, `SQUASH_MSG` conflict handling, `git reset --merge` rollback, and Gitflow dual-branch ancestry protection).
- [ ] **Opt-in Remote Synchronization** — Explicit `--fetch` (on `start`), `--push` and `--delete-remote` (on `finish`), optional `.gfc.json` remote defaults, and multi-remote (`upstream` + `origin`) support while preserving local-first defaults.
- [ ] **`github-flow` Strategy** — Direct `main` integration with short-lived branches and optional prefixes.
- [ ] **`env` Strategy (`gfc promote`)** — Environment branching (`main → staging → production`) with `gfc promote` and hotfix back-merges.
- [ ] **`gitlab-flow` Strategy** — Upstream-first workflow linked to deployment environment branches, reusing `gfc promote`.
- [ ] **`--rebase` Integration (`finish --rebase` & `sync --rebase`)** — Iterative multi-commit rebase conflict handling (`REBASE_HEAD`), `workBranch` snapshot rollback in `continue`/`abort`, and optional `.gfc.json` defaults.
- [ ] **Centralized & Code-Generated Documentation (`docs/`)** — Root `docs/` source generated from `command-registry.ts`, `errors.ts`, and Zod v4 schemas to feed `AI.md`, `skills/gfc/`, and the Astro website via Content Layer without manual duplication.
- [ ] **Native Core Migration to Rust (Long-Term / Blocked)** — Port `domain/`, `application/`, `infrastructure/`, and `ui/` to Rust (`clap`, `serde`, `schemars`, `strum`, `cliclack`, `cargo-zigbuild`) preserving Clean Architecture and JSON/`exitCode` contracts to shrink standalone binaries to ~1.5–3 MB; blocked until the functional roadmap stabilizes and Rust familiarity ensures maintainability.

## License

MIT
