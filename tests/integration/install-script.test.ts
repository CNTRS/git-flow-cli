import { createHash } from 'node:crypto';
import {
  chmod,
  exists,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'bun:test';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const installScriptPath = path.join(repoRoot, 'website/public/install.sh');

async function createMockReleaseArchive(
  releaseDir: string,
  archiveName: string,
  version: string,
): Promise<string> {
  const stageDir = await mkdtemp(path.join(tmpdir(), 'gfc-stage-'));
  try {
    const binPath = path.join(stageDir, 'gfc');
    await writeFile(binPath, `#!/bin/sh\necho "${version}"\n`, 'utf8');
    await chmod(binPath, 0o755);

    const archivePath = path.join(releaseDir, archiveName);
    await execa('tar', ['-czf', archivePath, '-C', stageDir, 'gfc']);

    const bytes = await readFile(archivePath);
    return createHash('sha256').update(bytes).digest('hex');
  } finally {
    await rm(stageDir, { recursive: true, force: true });
  }
}

async function createMockUnameDir(osName: string, archName: string) {
  const binDir = await mkdtemp(path.join(tmpdir(), 'gfc-uname-'));
  const unamePath = path.join(binDir, 'uname');
  const script = `#!/bin/sh
case "$1" in
  -s) echo "${osName}" ;;
  -m) echo "${archName}" ;;
  *) /usr/bin/uname "$@" ;;
esac
`;
  await writeFile(unamePath, script, 'utf8');
  await chmod(unamePath, 0o755);
  return binDir;
}

describe('install.sh (integration)', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  async function setupTempDirs() {
    const releaseDir = await mkdtemp(path.join(tmpdir(), 'gfc-release-'));
    const installDir = await mkdtemp(path.join(tmpdir(), 'gfc-install-'));
    tempDirs.push(releaseDir, installDir);
    return { releaseDir, installDir };
  }

  it('installs verified linux-x64 archive atomically and runs --version', async () => {
    const { releaseDir, installDir } = await setupTempDirs();
    const unameDir = await createMockUnameDir('Linux', 'x86_64');
    tempDirs.push(unameDir);

    const hash = await createMockReleaseArchive(
      releaseDir,
      'gfc-linux-x64.tar.gz',
      '0.1.0',
    );
    await writeFile(
      path.join(releaseDir, 'checksums.txt'),
      `${hash}  gfc-linux-x64.tar.gz\n`,
      'utf8',
    );

    const result = await execa('sh', [installScriptPath], {
      env: {
        ...process.env,
        PATH: `${unameDir}:${process.env.PATH ?? ''}`,
        GFC_RELEASE_BASE_URL: `file://${releaseDir}`,
        GFC_INSTALL_DIR: installDir,
        GFC_LIBC: 'gnu',
      },
      reject: false,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Installed gfc 0.1.0');

    const installedBin = path.join(installDir, 'gfc');
    const binStat = await stat(installedBin);
    expect(binStat.mode & 0o777).toBe(0o755);

    const versionRun = await execa(installedBin, ['--version']);
    expect(versionRun.stdout.trim()).toBe('0.1.0');
  });

  it('fails and refuses to install when SHA-256 checksum mismatches', async () => {
    const { releaseDir, installDir } = await setupTempDirs();
    const unameDir = await createMockUnameDir('Linux', 'x86_64');
    tempDirs.push(unameDir);

    await createMockReleaseArchive(releaseDir, 'gfc-linux-x64.tar.gz', '0.1.0');
    await writeFile(
      path.join(releaseDir, 'checksums.txt'),
      `${'0'.repeat(64)}  gfc-linux-x64.tar.gz\n`,
      'utf8',
    );

    const result = await execa('sh', [installScriptPath], {
      env: {
        ...process.env,
        PATH: `${unameDir}:${process.env.PATH ?? ''}`,
        GFC_RELEASE_BASE_URL: `file://${releaseDir}`,
        GFC_INSTALL_DIR: installDir,
        GFC_LIBC: 'gnu',
      },
      reject: false,
    });

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain('SHA-256 checksum mismatch');
    expect(await exists(path.join(installDir, 'gfc'))).toBe(false);
  });

  it('fails when checksums.txt is missing (mandatory verification)', async () => {
    const { releaseDir, installDir } = await setupTempDirs();
    const unameDir = await createMockUnameDir('Linux', 'x86_64');
    tempDirs.push(unameDir);

    await createMockReleaseArchive(releaseDir, 'gfc-linux-x64.tar.gz', '0.1.0');

    const result = await execa('sh', [installScriptPath], {
      env: {
        ...process.env,
        PATH: `${unameDir}:${process.env.PATH ?? ''}`,
        GFC_RELEASE_BASE_URL: `file://${releaseDir}`,
        GFC_INSTALL_DIR: installDir,
        GFC_LIBC: 'gnu',
      },
      reject: false,
    });

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain('Refusing to install without SHA-256');
    expect(await exists(path.join(installDir, 'gfc'))).toBe(false);
  });

  it('selects linux-x64-musl archive when GFC_LIBC=musl', async () => {
    const { releaseDir, installDir } = await setupTempDirs();
    const unameDir = await createMockUnameDir('Linux', 'x86_64');
    tempDirs.push(unameDir);

    const hash = await createMockReleaseArchive(
      releaseDir,
      'gfc-linux-x64-musl.tar.gz',
      '0.1.0-musl',
    );
    await writeFile(
      path.join(releaseDir, 'checksums.txt'),
      `${hash}  gfc-linux-x64-musl.tar.gz\n`,
      'utf8',
    );

    const result = await execa('sh', [installScriptPath], {
      env: {
        ...process.env,
        PATH: `${unameDir}:${process.env.PATH ?? ''}`,
        GFC_RELEASE_BASE_URL: `file://${releaseDir}`,
        GFC_INSTALL_DIR: installDir,
        GFC_LIBC: 'musl',
      },
      reject: false,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('gfc-linux-x64-musl.tar.gz');
    expect(result.stdout).toContain('Installed gfc 0.1.0-musl');
  });

  it('selects darwin-arm64 archive on macOS Apple Silicon', async () => {
    const { releaseDir, installDir } = await setupTempDirs();
    const unameDir = await createMockUnameDir('Darwin', 'arm64');
    tempDirs.push(unameDir);

    const hash = await createMockReleaseArchive(
      releaseDir,
      'gfc-darwin-arm64.tar.gz',
      '0.1.0-darwin',
    );
    await writeFile(
      path.join(releaseDir, 'checksums.txt'),
      `${hash}  gfc-darwin-arm64.tar.gz\n`,
      'utf8',
    );

    const result = await execa('sh', [installScriptPath], {
      env: {
        ...process.env,
        PATH: `${unameDir}:${process.env.PATH ?? ''}`,
        GFC_RELEASE_BASE_URL: `file://${releaseDir}`,
        GFC_INSTALL_DIR: installDir,
      },
      reject: false,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('gfc-darwin-arm64.tar.gz');
    expect(result.stdout).toContain('Installed gfc 0.1.0-darwin');
  });

  it('exits with guidance pointing to gfc-win32-x64.zip on Windows shells', async () => {
    const { releaseDir, installDir } = await setupTempDirs();
    const unameDir = await createMockUnameDir('MINGW64_NT-10.0', 'x86_64');
    tempDirs.push(unameDir);

    const result = await execa('sh', [installScriptPath], {
      env: {
        ...process.env,
        PATH: `${unameDir}:${process.env.PATH ?? ''}`,
        GFC_RELEASE_BASE_URL: `file://${releaseDir}`,
        GFC_INSTALL_DIR: installDir,
      },
      reject: false,
    });

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain('gfc-win32-x64.zip');
    expect(result.stderr).toContain('WSL');
  });
});
