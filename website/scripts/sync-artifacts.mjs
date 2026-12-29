import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const websiteRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const repoRoot = path.resolve(websiteRoot, '..');
const publicDir = path.join(websiteRoot, 'public');

mkdirSync(publicDir, { recursive: true });

// 1. Copy root AI.md -> website/public/AI.md
const aiMdSource = path.join(repoRoot, 'AI.md');
const aiMdContent = readFileSync(aiMdSource, 'utf8');
writeFileSync(path.join(publicDir, 'AI.md'), aiMdContent, 'utf8');

// 2. Generate website/public/schema.json from `node ../dist/cli.js --describe`
const cliDist = path.join(repoRoot, 'dist', 'cli.js');
if (!existsSync(cliDist)) {
  throw new Error(
    `Missing CLI bundle at ${cliDist}. Run "bun run build" in the repository root before building the website.`,
  );
}

const rawDescribe = execFileSync(process.execPath, [cliDist, '--describe'], {
  cwd: repoRoot,
  encoding: 'utf8',
});
const parsedDescribe = JSON.parse(rawDescribe);
writeFileSync(
  path.join(publicDir, 'schema.json'),
  `${JSON.stringify(parsedDescribe, null, 2)}\n`,
  'utf8',
);

// 3. Generate website/public/llms.txt index for AI agents
const siteBase = 'https://cntrs.github.io/git-flow-cli';
const llmsTxt = `# gfc (git-flow-cli)

> Local-first CLI tool for Git branch strategy management (trunk, gitflow, oneflow) built for humans (interactive TUI) and AI agents (deterministic --json API with atomic conflict recovery).

## Machine-Readable Agent Contracts

- [AI Quick Reference (AI.md)](${siteBase}/AI.md): Compact agent protocol, commands, exit codes (0, 1, 2), and error codes.
- [Live CLI JSON Schema (schema.json)](${siteBase}/schema.json): Complete \`gfc --describe\` specification generated from Zod v4 schemas.
- [Installer Script (install.sh)](${siteBase}/install.sh): POSIX shell installer for \`gfc\` native binaries (Linux glibc/musl incl. WSL, and macOS; Windows \`.zip\` available on GitHub Releases).

## Documentation

- [Getting Started](${siteBase}/docs/getting-started/): Installation via \`curl\` and first steps for humans and AI agents.
- [Configuration (.gfc.json)](${siteBase}/docs/configuration/): Strategy-discriminated configuration schema and options.
- [Strategies Overview & Step Runner](${siteBase}/docs/strategies/overview/): Declarative step execution across branching models.
- [Trunk-Based Strategy](${siteBase}/docs/strategies/trunk/): Short-lived feature and hotfix branches into \`main\`.
- [Gitflow Strategy](${siteBase}/docs/strategies/gitflow/): \`main\` + \`develop\` dual-branch workflow with tagged releases and hotfixes.
- [Oneflow Strategy](${siteBase}/docs/strategies/oneflow/): Single long-lived \`main\` branch with tagged releases and hotfixes.
- [Conflict Recovery (continue / abort)](${siteBase}/docs/conflict-recovery/): Atomic \`.git/gfc-state\` persistence and full snapshot rollback.
- [AI Agent Discovery & Protocol](${siteBase}/docs/ai-agents/overview/): 3-layer progressive disclosure (\`AI.md\`, \`--describe\`, Agent Skill).
- [JSON Contract & Schemas](${siteBase}/docs/ai-agents/json-contract/): Non-interactive rules, stdout/stderr isolation, and response payloads.
- [CLI Commands & Flags](${siteBase}/docs/reference/commands/): Complete reference for all \`gfc\` commands and flags.
- [Error Codes Catalog](${siteBase}/docs/reference/error-codes/): Closed catalog of \`exitCode: 1\` error codes and recovery guidance.
`;

writeFileSync(path.join(publicDir, 'llms.txt'), llmsTxt, 'utf8');
console.log('✔ Synced public/AI.md, public/schema.json, and public/llms.txt');
