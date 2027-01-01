import { describe, expect, it } from 'bun:test';
import { formatText } from '../../../src/ui/formatters/text.formatter.js';

describe('formatText', () => {
  it('formats init and start success responses', () => {
    expect(
      formatText({
        status: 'SUCCESS',
        exitCode: 0,
        action: 'INIT',
        configPath: '.gfc.json',
        strategy: 'trunk',
        message: "Initialized .gfc.json with strategy 'trunk'.",
      }),
    ).toBe("✔ Initialized .gfc.json with strategy 'trunk'.");

    expect(
      formatText({
        status: 'SUCCESS',
        exitCode: 0,
        action: 'FEATURE_START',
        strategy: 'trunk',
        baseBranch: 'main',
        currentBranch: 'feature/auth',
        message: "Created and switched to branch 'feature/auth' from 'main'.",
      }),
    ).toBe("✔ Created and switched to branch 'feature/auth' from 'main'.");
  });

  it('formats status responses including pending and stale flows', () => {
    const uninit = formatText({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'STATUS',
      initialized: false,
      strategy: null,
      currentBranch: 'main',
      workType: null,
      isDirty: false,
      pendingFlow: null,
      staleFlow: false,
      recommendedAction: 'gfc init --strategy trunk --json',
    });
    expect(uninit).toContain('Initialized:   no');
    expect(uninit).toContain('Strategy:      none');
    expect(uninit).toContain('Working tree:  clean');
    expect(uninit).toContain('Next:          gfc init --strategy trunk --json');

    const stale = formatText({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'STATUS',
      initialized: true,
      strategy: 'gitflow',
      currentBranch: 'hotfix/1.2.1',
      workType: 'hotfix',
      isDirty: true,
      pendingFlow: {
        action: 'HOTFIX_FINISH',
        workBranch: 'hotfix/1.2.1',
        completedSteps: ['MERGE:main', 'CREATE_TAG:v1.2.1'],
        remainingSteps: ['MERGE:develop', 'DELETE_LOCAL_BRANCH:hotfix/1.2.1'],
      },
      staleFlow: true,
      recommendedAction: 'gfc abort --json',
    });
    expect(stale).toContain('Working tree:  dirty');
    expect(stale).toContain('Pending flow:  HOTFIX_FINISH (hotfix/1.2.1)');
    expect(stale).toContain('⚠ Stale flow detected.');
    expect(stale).toContain('Next:          gfc abort --json');
  });

  it('formats finish, conflict, abort, and error responses', () => {
    const finish = formatText({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'RELEASE_FINISH',
      currentBranch: 'develop',
      createdTag: 'v1.0.0',
      deletedBranch: 'release/1.0.0',
      message:
        "Merged 'release/1.0.0' into 'develop', created tag 'v1.0.0', and deleted local branch 'release/1.0.0'.",
    });
    expect(finish).toContain('✔ Merged');
    expect(finish).toContain('Current branch: develop');
    expect(finish).toContain('Tag: v1.0.0');
    expect(finish).toContain('Deleted branch: release/1.0.0');

    const conflict = formatText({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'HOTFIX_FINISH',
      pendingStateFile: '.git/gfc-state',
      conflictedFiles: ['src/auth.ts', 'package.json'],
      completedSteps: ['MERGE:main', 'CREATE_TAG:v1.2.1'],
      remainingSteps: ['MERGE:develop', 'DELETE_LOCAL_BRANCH:hotfix/1.2.1'],
      message: 'Merge conflicts detected.',
      recommendedAction: 'gfc continue --json',
    });
    expect(conflict).toContain('⚠ Merge conflicts detected.');
    expect(conflict).toContain('    - src/auth.ts');
    expect(conflict).toContain('    - package.json');
    expect(conflict).toContain(
      'Completed steps: MERGE:main → CREATE_TAG:v1.2.1',
    );
    expect(conflict).toContain(
      'Remaining steps: MERGE:develop → DELETE_LOCAL_BRANCH:hotfix/1.2.1',
    );

    const abort = formatText({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'ABORT',
      abortedAction: 'HOTFIX_FINISH',
      currentBranch: 'hotfix/1.2.1',
      restoredBranches: ['main', 'develop'],
      removedTag: 'v1.2.1',
      message: "Aborted 'HOTFIX_FINISH'.",
    });
    expect(abort).toContain("✔ Aborted 'HOTFIX_FINISH'.");
    expect(abort).toContain('Restored branches: main, develop');
    expect(abort).toContain('Removed tag: v1.2.1');
    expect(abort).toContain('Current branch: hotfix/1.2.1');

    const error = formatText({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'BRANCH_TYPE_MISMATCH',
      message: "Current branch 'feature/auth' is not a 'release' branch.",
      recommendedAction: 'gfc feature finish --json',
    });
    expect(error).toContain('✖ Error [BRANCH_TYPE_MISMATCH]');
    expect(error).toContain('Next: gfc feature finish --json');

    const sync = formatText({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      strategy: 'gitflow',
      workType: 'release',
      sourceBranch: 'main',
      currentBranch: 'release/1.2.0',
      pulledCurrentBranch: false,
      pulledSourceBranch: true,
      upToDate: false,
      message: "Synced 'release/1.2.0' with changes from 'main'.",
    });
    expect(sync).toContain(
      "✔ Synced 'release/1.2.0' with changes from 'main'.",
    );
    expect(sync).toContain('Current branch: release/1.2.0');
    expect(sync).toContain('Source branch: main');

    const squashFinish = formatText({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/auth',
      message:
        "Squashed and merged 'feature/auth' into 'main' and deleted local branch 'feature/auth'.",
    });
    expect(squashFinish).toContain('✔ Squashed and merged');
    expect(squashFinish).toContain('Deleted branch: feature/auth');
  });
});
