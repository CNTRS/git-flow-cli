export interface RuntimeOptions {
  json?: boolean;
  yes?: boolean;
}

export function isNonInteractive(
  options: RuntimeOptions,
  env: NodeJS.ProcessEnv = process.env,
  stdinIsTTY: boolean = Boolean(process.stdin.isTTY),
  stdoutIsTTY: boolean = Boolean(process.stdout.isTTY),
): boolean {
  return Boolean(
    options.json ||
      options.yes ||
      !stdinIsTTY ||
      !stdoutIsTTY ||
      env.CI === 'true',
  );
}
