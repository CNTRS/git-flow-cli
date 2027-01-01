import { Command } from 'commander';
import pkg from '../../package.json' with { type: 'json' };
import { AbortUseCase } from '../application/abort.use-case.js';
import { ContinueUseCase } from '../application/continue.use-case.js';
import { FinishWorkUseCase } from '../application/finish-work.use-case.js';
import { InitUseCase } from '../application/init.use-case.js';
import type { CliResponse, ErrorResponse } from '../application/responses.js';
import { buildDefaultSquashSubject } from '../application/squash-message.helper.js';
import { StartWorkUseCase } from '../application/start-work.use-case.js';
import { StatusUseCase } from '../application/status.use-case.js';
import { SyncUseCase } from '../application/sync.use-case.js';
import type { WorkType } from '../domain/config.model.js';
import { AppError } from '../domain/errors.js';
import { createStrategy } from '../domain/strategy/strategy.factory.js';
import { ConfigRepository } from '../infrastructure/config/config.repository.js';
import { StateRepository } from '../infrastructure/config/state.repository.js';
import { GitAdapter } from '../infrastructure/git/git.adapter.js';
import { buildDescribePayload } from './command-registry.js';
import { formatJson } from './formatters/json.formatter.js';
import { formatText } from './formatters/text.formatter.js';
import {
  clackPromptDriver,
  UserCancelledError,
} from './prompts/prompt.driver.js';
import {
  confirmAbort,
  confirmFinish,
  confirmSync,
  resolveSquashMessage,
} from './prompts/confirm.prompt.js';
import { resolveInitInput } from './prompts/init.prompt.js';
import { resolveStartInput } from './prompts/start.prompt.js';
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
  action: (options: {
    nonInteractive: boolean;
    interactive: boolean;
  }) => Promise<CliResponse>,
): Promise<void> {
  const globalOpts = cmd.optsWithGlobals<GlobalOptions>();
  const jsonMode = Boolean(globalOpts.json);
  const nonInteractive = isNonInteractive(globalOpts);
  const interactive = !nonInteractive;

  try {
    const response = await action({ nonInteractive, interactive });
    writeResponse(response, jsonMode);
  } catch (error) {
    if (error instanceof UserCancelledError) {
      clackPromptDriver.cancel(error.message);
      process.exitCode = 1;
      return;
    }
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
      await runAction(cmd, async ({ interactive }) => {
        const resolvedName = await resolveStartInput(
          workType,
          name,
          interactive,
        );
        const { git, configRepo, stateRepo } = createDependencies();
        const useCase = new StartWorkUseCase(git, configRepo, stateRepo);
        return useCase.execute({ workType, name: resolvedName });
      });
    });

  group
    .command('finish')
    .description(`Finish the current ${workType} branch`)
    .option('--keep', 'Keep local branch after merging')
    .option('--squash', 'Squash branch commits into a single commit on finish')
    .option(
      '--no-squash',
      'Use a standard --no-ff merge even when squashOnFinish is enabled in .gfc.json',
    )
    .option(
      '-m, --message <message>',
      'Custom commit message when finishing with squash',
    )
    .action(
      async (
        opts: { keep?: boolean; squash?: boolean; message?: string },
        cmd: Command,
      ) => {
        await runAction(cmd, async ({ interactive }) => {
          const squashSource = cmd.getOptionValueSource('squash');
          const squash =
            squashSource === 'cli' ? Boolean(opts.squash) : undefined;
          const { git, configRepo, stateRepo } = createDependencies();
          let message = opts.message;

          if (interactive && (await git.isGitRepo())) {
            const currentBranch = await git.getCurrentBranch();
            let effectiveSquash = Boolean(squash);
            let defaultSubject = `Squash merge branch '${currentBranch ?? workType}'`;

            if (currentBranch && (await configRepo.exists())) {
              try {
                const config = await configRepo.load();
                const plan = createStrategy(config).planFinish(
                  workType,
                  currentBranch,
                  {
                    keepBranch: Boolean(opts.keep),
                    ...(squash !== undefined ? { squash } : {}),
                    ...(message !== undefined ? { message } : {}),
                  },
                );
                effectiveSquash = plan.operation === 'SQUASH';
                if (
                  effectiveSquash &&
                  message === undefined &&
                  (await git.branchExists(plan.finalBranch))
                ) {
                  const commits = await git.getBranchCommitMessages(
                    plan.finalBranch,
                    currentBranch,
                  );
                  defaultSubject = buildDefaultSquashSubject(
                    currentBranch,
                    plan.finalBranch,
                    commits,
                  );
                }
              } catch {
                // Defer validation errors to FinishWorkUseCase
              }
            }

            await confirmFinish(
              workType,
              currentBranch,
              interactive,
              undefined,
              { squash: effectiveSquash },
            );
            if (effectiveSquash && message === undefined) {
              message = await resolveSquashMessage(
                defaultSubject,
                message,
                interactive,
              );
            }
          }

          const useCase = new FinishWorkUseCase(git, configRepo, stateRepo);
          return useCase.execute({
            workType,
            keepBranch: Boolean(opts.keep),
            ...(squash !== undefined ? { squash } : {}),
            ...(message !== undefined ? { message } : {}),
          });
        });
      },
    );
}

const program = new Command();

program
  .name('gfc')
  .description(
    'A CLI tool for branch strategy management built for humans and AI agents.',
  )
  .version(pkg.version)
  .option('--json', 'Output responses as JSON (implies non-interactive)')
  .option('-y, --yes', 'Skip confirmation prompts and use defaults')
  .option('--describe', 'Print the complete CLI API specification as JSON')
  .action((opts: { describe?: boolean }) => {
    if (opts.describe) {
      process.stdout.write(
        `${JSON.stringify(buildDescribePayload(pkg.version), null, 2)}\n`,
      );
      process.exitCode = 0;
      return;
    }
    program.outputHelp();
  });

program
  .command('init')
  .description('Initialize or update the .gfc.json configuration')
  .option('--strategy <strategy>', 'Branching strategy (trunk|gitflow|oneflow)')
  .option('--main <branch>', 'Main branch name')
  .option('--develop <branch>', 'Develop branch name (gitflow)')
  .option('--keep-branches', 'Keep local branches after finishing')
  .option(
    '--squash',
    'Squash branch commits into a single commit on finish by default',
  )
  .action(
    async (
      opts: {
        strategy?: string;
        main?: string;
        develop?: string;
        keepBranches?: boolean;
        squash?: boolean;
      },
      cmd: Command,
    ) => {
      await runAction(cmd, async ({ interactive }) => {
        const resolvedOpts = await resolveInitInput(opts, interactive);
        const { git, configRepo } = createDependencies();
        const useCase = new InitUseCase(git, configRepo);
        return useCase.execute(resolvedOpts);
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
  .command('sync')
  .description('Sync the current work branch with its strategy source branch')
  .option(
    '--pull',
    "Fetch 'origin' and merge remote changes for the current work branch before syncing",
  )
  .option(
    '--pull-source',
    "Fast-forward the local source branch from 'origin' without switching branches before syncing",
  )
  .action(
    async (opts: { pull?: boolean; pullSource?: boolean }, cmd: Command) => {
      await runAction(cmd, async ({ interactive }) => {
        const { git, configRepo, stateRepo } = createDependencies();
        if (interactive && (await git.isGitRepo())) {
          await confirmSync(
            await git.getCurrentBranch(),
            {
              pull: Boolean(opts.pull),
              pullSource: Boolean(opts.pullSource),
            },
            interactive,
          );
        }
        const useCase = new SyncUseCase(git, configRepo, stateRepo);
        return useCase.execute({
          pull: Boolean(opts.pull),
          pullSource: Boolean(opts.pullSource),
        });
      });
    },
  );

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
    await runAction(cmd, async ({ interactive }) => {
      const { git, stateRepo } = createDependencies();
      if (interactive && (await git.isGitRepo())) {
        const state = await stateRepo.load();
        if (state) {
          await confirmAbort(
            state.pendingAction,
            state.workBranch,
            interactive,
          );
        }
      }
      const useCase = new AbortUseCase(git, stateRepo);
      return useCase.execute();
    });
  });

registerWorkCommands(program, 'feature', 'name');
registerWorkCommands(program, 'hotfix', 'version');
registerWorkCommands(program, 'release', 'version');

await program.parseAsync();
