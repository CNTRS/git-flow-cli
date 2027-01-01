import { z } from 'zod';
import {
  AbortResponseSchema,
  ConflictResponseSchema,
  ErrorResponseSchema,
  FinishSuccessResponseSchema,
  InitResponseSchema,
  StartWorkResponseSchema,
  StatusResponseSchema,
  SyncSuccessResponseSchema,
} from '../application/responses.js';
import { ERROR_CODES } from '../domain/errors.js';

export interface GlobalFlagSpec {
  name: string;
  alias?: string;
  type: 'boolean';
  description: string;
}

export interface CommandArgSpec {
  name: string;
  required: boolean;
  type: 'string';
  description: string;
}

export interface CommandFlagSpec {
  name: string;
  type: 'string' | 'boolean';
  values?: string[];
  required?: boolean;
  description: string;
}

export interface ExitCodeSpec {
  status: 'SUCCESS' | 'ERROR' | 'CONFLICT';
  responseSchema: z.ZodType;
}

export interface CommandSpec {
  name: string;
  description: string;
  args: CommandArgSpec[];
  flags: CommandFlagSpec[];
  exitCodes: Record<string, ExitCodeSpec>;
}

export const GLOBAL_FLAGS: GlobalFlagSpec[] = [
  {
    name: 'json',
    type: 'boolean',
    description: 'Output responses as JSON (implies non-interactive)',
  },
  {
    name: 'yes',
    alias: 'y',
    type: 'boolean',
    description: 'Skip confirmation prompts and use defaults',
  },
  {
    name: 'describe',
    type: 'boolean',
    description: 'Print this API specification as JSON and exit 0',
  },
];

const standardErrorExit: ExitCodeSpec = {
  status: 'ERROR',
  responseSchema: ErrorResponseSchema,
};

const conflictExit: ExitCodeSpec = {
  status: 'CONFLICT',
  responseSchema: ConflictResponseSchema,
};

const finishFlags: CommandFlagSpec[] = [
  {
    name: 'keep',
    type: 'boolean',
    description: 'Keep local branch after merging',
  },
  {
    name: 'squash',
    type: 'boolean',
    description: 'Squash branch commits into a single commit on finish',
  },
  {
    name: 'no-squash',
    type: 'boolean',
    description:
      'Use a standard --no-ff merge even when squashOnFinish is enabled in .gfc.json',
  },
  {
    name: 'message',
    type: 'string',
    description:
      'Custom commit message when finishing with squash (-m, --message)',
  },
];

export const COMMAND_SPECS: CommandSpec[] = [
  {
    name: 'init',
    description: 'Initialize or update the .gfc.json configuration',
    args: [],
    flags: [
      {
        name: 'strategy',
        type: 'string',
        values: ['trunk', 'gitflow', 'oneflow'],
        required: true,
        description: 'Branching strategy to configure',
      },
      {
        name: 'main',
        type: 'string',
        description: 'Main branch name (default: main)',
      },
      {
        name: 'develop',
        type: 'string',
        description: 'Develop branch name for gitflow (default: develop)',
      },
      {
        name: 'keep-branches',
        type: 'boolean',
        description: 'Keep local branches after finishing',
      },
      {
        name: 'squash',
        type: 'boolean',
        description:
          'Squash branch commits into a single commit on finish by default',
      },
    ],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: InitResponseSchema },
      '1': standardErrorExit,
    },
  },
  {
    name: 'status',
    description: 'Show repository strategy status and recommended action',
    args: [],
    flags: [],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: StatusResponseSchema },
      '1': standardErrorExit,
    },
  },
  {
    name: 'sync',
    description: 'Sync the current work branch with its strategy source branch',
    args: [],
    flags: [
      {
        name: 'pull',
        type: 'boolean',
        description:
          "Fetch 'origin' and merge remote changes for the current work branch before syncing",
      },
      {
        name: 'pull-source',
        type: 'boolean',
        description:
          "Fast-forward the local source branch from 'origin' without switching branches before syncing",
      },
    ],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: SyncSuccessResponseSchema },
      '1': standardErrorExit,
      '2': conflictExit,
    },
  },
  {
    name: 'continue',
    description: 'Resume a pending flow after resolving merge conflicts',
    args: [],
    flags: [],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: FinishSuccessResponseSchema },
      '1': standardErrorExit,
      '2': conflictExit,
    },
  },
  {
    name: 'abort',
    description: 'Abort a pending flow and restore previous branch state',
    args: [],
    flags: [],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: AbortResponseSchema },
      '1': standardErrorExit,
    },
  },
  {
    name: 'feature start',
    description: 'Start a new feature branch from the strategy base branch',
    args: [
      {
        name: 'name',
        required: true,
        type: 'string',
        description: 'Feature branch name suffix',
      },
    ],
    flags: [],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: StartWorkResponseSchema },
      '1': standardErrorExit,
    },
  },
  {
    name: 'feature finish',
    description:
      'Finish the current feature branch according to the active strategy',
    args: [],
    flags: finishFlags,
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: FinishSuccessResponseSchema },
      '1': standardErrorExit,
      '2': conflictExit,
    },
  },
  {
    name: 'hotfix start',
    description: 'Start a new hotfix branch from the strategy base branch',
    args: [
      {
        name: 'version',
        required: true,
        type: 'string',
        description: 'Hotfix version suffix',
      },
    ],
    flags: [],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: StartWorkResponseSchema },
      '1': standardErrorExit,
    },
  },
  {
    name: 'hotfix finish',
    description:
      'Finish the current hotfix branch according to the active strategy',
    args: [],
    flags: finishFlags,
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: FinishSuccessResponseSchema },
      '1': standardErrorExit,
      '2': conflictExit,
    },
  },
  {
    name: 'release start',
    description: 'Start a new release branch from the strategy base branch',
    args: [
      {
        name: 'version',
        required: true,
        type: 'string',
        description: 'Release version suffix',
      },
    ],
    flags: [],
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: StartWorkResponseSchema },
      '1': standardErrorExit,
    },
  },
  {
    name: 'release finish',
    description:
      'Finish the current release branch according to the active strategy',
    args: [],
    flags: finishFlags,
    exitCodes: {
      '0': { status: 'SUCCESS', responseSchema: FinishSuccessResponseSchema },
      '1': standardErrorExit,
      '2': conflictExit,
    },
  },
];

export interface DescribePayload {
  tool: 'gfc';
  version: string;
  description: string;
  globalFlags: GlobalFlagSpec[];
  errorCodes: string[];
  commands: Array<{
    name: string;
    description: string;
    args: CommandArgSpec[];
    flags: CommandFlagSpec[];
    exitCodes: Record<
      string,
      {
        status: 'SUCCESS' | 'ERROR' | 'CONFLICT';
        schema: Record<string, unknown>;
      }
    >;
  }>;
}

export function buildDescribePayload(version: string): DescribePayload {
  return {
    tool: 'gfc',
    version,
    description:
      'A CLI tool for branch strategy management built for humans and AI agents.',
    globalFlags: GLOBAL_FLAGS,
    errorCodes: [...ERROR_CODES],
    commands: COMMAND_SPECS.map((command) => ({
      name: command.name,
      description: command.description,
      args: command.args,
      flags: command.flags,
      exitCodes: Object.fromEntries(
        Object.entries(command.exitCodes).map(([code, exitSpec]) => [
          code,
          {
            status: exitSpec.status,
            schema: z.toJSONSchema(exitSpec.responseSchema) as Record<
              string,
              unknown
            >,
          },
        ]),
      ),
    })),
  };
}
