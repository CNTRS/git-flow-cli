import { Command } from 'commander';
import pkg from '../../package.json' with { type: 'json' };
import { AbortUseCase } from '../application/abort.use-case.js';
import { ContinueUseCase } from '../application/continue.use-case.js';
import { FinishWorkUseCase } from '../application/finish-work.use-case.js';
import { InitUseCase } from '../application/init.use-case.js';
import type { CliResponse, ErrorResponse } from '../application/responses.js';
import { StartWorkUseCase } from '../application/start-work.use-case.js';
import { StatusUseCase } from '../application/status.use-case.js';
import type { WorkType } from '../domain/config.model.js';
import { AppError } from '../domain/errors.js';
import { ConfigRepository } from '../infrastructure/config/config.repository.js';
import { StateRepository } from '../infrastructure/config/state.repository.js';
import { GitAdapter } from '../infrastructure/git/git.adapter.js';
import { formatJson } from './formatters/json.formatter.js';
import { formatText } from './formatters/text.formatter.js';
import { isNonInteractive } from './runtime.js';

interface GlobalOptions {
  json?: boolean;
  yes?: boolean;
}

function createDependencies() {
  const git = new GitAdapter(process.cwd());
  const configRepo = new ConfigRepository(git);
  const stateRepo = new StateRepository(git);
  return { git, configRepo, stateRepo };
}

function writeResponse(response: CliResponse, jsonMode: boolean): void {
  if (jsonMode) {
    process.stdout.write(`${formatJson(response)}\n`);
  } else {
    const stream = response.exitCode === 0 ? process.stdout : process.stderr;
    stream.write(`${formatText(response)}\n`);
  }
  process.exitCode = response.exitCode;
}

function toErrorResponse(error: unknown): ErrorResponse {
  if (error instanceof AppError) {
    return {
      status: 'ERROR',
      exitCode: 1,
      errorCode: error.code,
      message: error.message,
      ...(error.recommendedAction
        ? { recommendedAction: error.recommendedAction }
        : {}),
    };
  }

  return {
    status: 'ERROR',
    exitCode: 1,
    errorCode: 'GIT_COMMAND_FAILED',
    message: error instanceof Error ? error.message : String(error),
  };
}

async function runAction(
  cmd: Command,
  action: (options: { nonInteractive: boolean }) => Promise<CliResponse>,
): Promise<void> {
  const globalOpts = cmd.optsWithGlobals<GlobalOptions>();
  const jsonMode = Boolean(globalOpts.json);
  const nonInteractive = isNonInteractive(globalOpts);

  try {
    const response = await action({ nonInteractive });
    writeResponse(response, jsonMode);
  } catch (error) {
    writeResponse(toErrorResponse(error), jsonMode);
  }
}

function registerWorkCommands(
  program: Command,
  workType: WorkType,
  argLabel: string,
): void {
  const group = program
    .command(workType)
    .description(`Manage ${workType} branches`);

  group
    .command('start')
    .description(`Start a new ${workType} branch`)
    .argument(`[${argLabel}]`, `${workType} ${argLabel}`)
    .action(async (name: string | undefined, _opts: unknown, cmd: Command) => {
      await runAction(cmd, async () => {
        const { git, configRepo, stateRepo } = createDependencies();
        const useCase = new StartWorkUseCase(git, configRepo, stateRepo);
        return useCase.execute({ workType, name });
      });
    });

  group
    .command('finish')
    .description(`Finish the current ${workType} branch`)
    .option('--keep', 'Keep local branch after merging')
    .action(async (opts: { keep?: boolean }, cmd: Command) => {
      await runAction(cmd, async () => {
        const { git, configRepo, stateRepo } = createDependencies();
        const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);
        return useCase.execute({
          workType,
          keepBranch: Boolean(opts.keep),
        });
      });
    });
}

const program = new Command();

program
  .name('gfc')
  .description(
    'A CLI tool for branch strategy management built for humans and AI agents.',
  )
  .version(pkg.version)
  .option('--json', 'Output responses as JSON (implies non-interactive)')
  .option('-y, --yes', 'Skip confirmation prompts and use defaults');

program
  .command('init')
  .description('Initialize or update the .gfc.json configuration')
  .option('--strategy <strategy>', 'Branching strategy (trunk|gitflow|oneflow)')
  .option('--main <branch>', 'Main branch name')
  .option('--develop <branch>', 'Develop branch name (gitflow)')
  .option('--keep-branches', 'Keep local branches after finishing')
  .action(
    async (
      opts: {
        strategy?: string;
        main?: string;
        develop?: string;
        keepBranches?: boolean;
      },
      cmd: Command,
    ) => {
      await runAction(cmd, async () => {
        const { git, configRepo } = createDependencies();
        const useCase = new InitUseCase(git, configRepo);
        return useCase.execute(opts);
      });
    },
  );

program
  .command('status')
  .description('Show repository strategy status and recommended action')
  .action(async (_opts: unknown, cmd: Command) => {
    await runAction(cmd, async () => {
      const { git, configRepo, stateRepo } = createDependencies();
      const useCase = new StatusUseCase(git, configRepo, stateRepo);
      return useCase.execute();
    });
  });

program
  .command('continue')
  .description('Resume a pending flow after resolving merge conflicts')
  .action(async (_opts: unknown, cmd: Command) => {
    await runAction(cmd, async () => {
      const { git, stateRepo } = createDependencies();
      const useCase = new ContinueUseCase(git, stateRepo);
      return useCase.execute();
    });
  });

program
  .command('abort')
  .description('Abort a pending flow and restore previous branch state')
  .action(async (_opts: unknown, cmd: Command) => {
    await runAction(cmd, async () => {
      const { git, stateRepo } = createDependencies();
      const useCase = new AbortUseCase(git, stateRepo);
      return useCase.execute();
    });
  });

registerWorkCommands(program, 'feature', 'name');
registerWorkCommands(program, 'hotfix', 'version');
registerWorkCommands(program, 'release', 'version');

await program.parseAsync();
