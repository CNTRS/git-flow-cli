import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  createReadStream,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface ReleaseTarget {
  id: string;
  bunTarget: Bun.Build.CompileTarget;
  binaryName: string;
  archiveName: string;
  archiveFormat: 'tar.gz' | 'zip';
}

const TRIM_REMOVE: Bun.Build.TrimFeature[] = [
  'sqlite',
  'sql',
  'redis',
  's3',
  'image',
  'webassembly',
  'ffi',
  'native-code',
  'html-rewriter',
  'http2',
  'http3',
  'websocket',
  'serve',
  'fetch',
  'brotli',
  'temporal',
  'inspector',
  'profiler',
  'shell',
  'node-vm',
  'bundled-root-certs',
  'markdown',
  'yaml',
  'toml',
  'json5',
  'jsonc',
  'jsonl',
  'xml',
];

const RELEASE_TARGETS: readonly ReleaseTarget[] = [
  {
    id: 'linux-x64',
    bunTarget: 'bun-linux-x64',
    binaryName: 'gfc',
    archiveName: 'gfc-linux-x64.tar.gz',
    archiveFormat: 'tar.gz',
  },
  {
    id: 'linux-arm64',
    bunTarget: 'bun-linux-arm64',
    binaryName: 'gfc',
    archiveName: 'gfc-linux-arm64.tar.gz',
    archiveFormat: 'tar.gz',
  },
  {
    id: 'linux-x64-musl',
    bunTarget: 'bun-linux-x64-musl',
    binaryName: 'gfc',
    archiveName: 'gfc-linux-x64-musl.tar.gz',
    archiveFormat: 'tar.gz',
  },
  {
    id: 'linux-arm64-musl',
    bunTarget: 'bun-linux-arm64-musl',
    binaryName: 'gfc',
    archiveName: 'gfc-linux-arm64-musl.tar.gz',
    archiveFormat: 'tar.gz',
  },
  {
    id: 'darwin-arm64',
    bunTarget: 'bun-darwin-arm64',
    binaryName: 'gfc',
    archiveName: 'gfc-darwin-arm64.tar.gz',
    archiveFormat: 'tar.gz',
  },
  {
    id: 'darwin-x64',
    bunTarget: 'bun-darwin-x64',
    binaryName: 'gfc',
    archiveName: 'gfc-darwin-x64.tar.gz',
    archiveFormat: 'tar.gz',
  },
  {
    id: 'win32-x64',
    bunTarget: 'bun-windows-x64',
    binaryName: 'gfc.exe',
    archiveName: 'gfc-win32-x64.zip',
    archiveFormat: 'zip',
  },
];

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const entrypoint = path.join(repoRoot, 'src', 'ui', 'cli.ts');
const binDir = path.join(repoRoot, 'bin');
const releaseDir = path.join(binDir, 'release');

function formatMiB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function compileBinary(options: {
  outfile: string;
  target?: Bun.Build.CompileTarget;
  label: string;
}): Promise<void> {
  const compileOptions: Bun.CompileBuildOptions = {
    outfile: options.outfile,
    autoloadDotenv: false,
    autoloadBunfig: false,
    trim: {
      locales: ['en'],
      remove: TRIM_REMOVE,
      log: true,
    },
    ...(options.target ? { target: options.target } : {}),
  };

  const result = await Bun.build({
    entrypoints: [entrypoint],
    format: 'esm',
    minify: true,
    bytecode: true,
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    compile: compileOptions,
  });

  if (!result.success) {
    const details = result.logs.map((log) => log.message).join('\n');
    throw new Error(`Build failed for '${options.label}':\n${details}`);
  }

  for (const log of result.logs) {
    if (log.message.startsWith('compile.trim:')) {
      console.log(`  [${options.label}] ${log.message}`);
    }
  }
}

function packageArchive(target: ReleaseTarget, stageDir: string): string {
  const binaryPath = path.join(stageDir, target.binaryName);
  const archivePath = path.join(releaseDir, target.archiveName);

  if (target.archiveFormat === 'tar.gz') {
    chmodSync(binaryPath, 0o755);
    execFileSync('tar', [
      '-czf',
      archivePath,
      '-C',
      stageDir,
      target.binaryName,
    ]);
  } else {
    execFileSync('zip', ['-q', '-j', archivePath, binaryPath]);
  }

  return archivePath;
}

function parseArgs(argv: string[]): { local: boolean; only?: string } {
  let local = false;
  let only: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--local') {
      local = true;
    } else if (arg === '--only') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error('Flag --only requires a target ID.');
      }
      only = value;
      i += 1;
    } else if (arg?.startsWith('--only=')) {
      only = arg.slice('--only='.length);
      if (!only) {
        throw new Error('Flag --only= requires a target ID.');
      }
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (local && only) {
    throw new Error('Cannot combine --local with --only.');
  }

  return { local, ...(only ? { only } : {}) };
}

async function main(): Promise<void> {
  const { local, only } = parseArgs(process.argv.slice(2));

  if (local) {
    mkdirSync(binDir, { recursive: true });
    const outfile = path.join(
      binDir,
      process.platform === 'win32' ? 'gfc.exe' : 'gfc',
    );
    console.log(`Building local trimmed binary -> ${outfile}`);
    await compileBinary({ outfile, label: 'local' });
    chmodSync(outfile, 0o755);
    console.log(`✔ Built ${outfile} (${formatMiB(statSync(outfile).size)})`);
    return;
  }

  const targets = only
    ? RELEASE_TARGETS.filter((target) => target.id === only)
    : RELEASE_TARGETS;

  if (targets.length === 0) {
    const validIds = RELEASE_TARGETS.map((t) => t.id).join(', ');
    throw new Error(`Unknown target '${only}'. Valid targets: ${validIds}`);
  }

  rmSync(releaseDir, { recursive: true, force: true });
  mkdirSync(releaseDir, { recursive: true });

  const stagingRoot = path.join(releaseDir, '.staging');
  mkdirSync(stagingRoot, { recursive: true });

  const checksums: Array<{ file: string; hash: string }> = [];

  try {
    for (const target of targets) {
      const stageDir = path.join(stagingRoot, target.id);
      mkdirSync(stageDir, { recursive: true });
      const binaryPath = path.join(stageDir, target.binaryName);

      console.log(`Building ${target.id} (${target.bunTarget})...`);
      await compileBinary({
        outfile: binaryPath,
        target: target.bunTarget,
        label: target.id,
      });

      const binarySize = statSync(binaryPath).size;
      const archivePath = packageArchive(target, stageDir);
      const archiveSize = statSync(archivePath).size;
      const hash = await sha256File(archivePath);

      checksums.push({ file: target.archiveName, hash });
      console.log(
        `✔ ${target.archiveName} (binary ${formatMiB(binarySize)} -> archive ${formatMiB(archiveSize)})`,
      );
    }
  } finally {
    rmSync(stagingRoot, { recursive: true, force: true });
  }

  checksums.sort((a, b) => a.file.localeCompare(b.file));
  const checksumsContent = `${checksums
    .map((entry) => `${entry.hash}  ${entry.file}`)
    .join('\n')}\n`;
  const checksumsPath = path.join(releaseDir, 'checksums.txt');
  writeFileSync(checksumsPath, checksumsContent, 'utf8');
  console.log(`✔ Wrote ${checksumsPath}`);
}

await main();
