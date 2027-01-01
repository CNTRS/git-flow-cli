import { describe, expect, it, vi } from 'bun:test';
import {
  confirmAbort,
  confirmFinish,
  confirmSync,
  resolveSquashMessage,
} from '../../../src/ui/prompts/confirm.prompt.js';
import { resolveInitInput } from '../../../src/ui/prompts/init.prompt.js';
import {
  type PromptDriver,
  UserCancelledError,
} from '../../../src/ui/prompts/prompt.driver.js';
import { resolveStartInput } from '../../../src/ui/prompts/start.prompt.js';

const CANCEL = Symbol('cancel');

function createMockDriver(overrides: Partial<PromptDriver> = {}): PromptDriver {
  return {
    intro: vi.fn(),
    outro: vi.fn(),
    cancel: vi.fn(),
    select: vi.fn(),
    text: vi.fn(),
    confirm: vi.fn(),
    isCancel: (value): value is symbol => value === CANCEL,
    ...overrides,
  };
}

describe('interactive prompts', () => {
  describe('non-interactive mode', () => {
    it('never invokes any prompt driver method', async () => {
      const driver = createMockDriver();

      expect(await resolveInitInput({}, false, driver)).toEqual({});
      expect(await resolveStartInput('feature', undefined, false, driver)).toBe(
        undefined,
      );
      await expect(
        confirmFinish('feature', 'feature/auth', false, driver),
      ).resolves.toBeUndefined();
      await expect(
        confirmAbort('FEATURE_FINISH', 'feature/auth', false, driver),
      ).resolves.toBeUndefined();
      await expect(
        confirmSync(
          'feature/auth',
          { pull: true, pullSource: true },
          false,
          driver,
        ),
      ).resolves.toBeUndefined();
      expect(
        await resolveSquashMessage('feat: default', undefined, false, driver),
      ).toBeUndefined();

      expect(driver.intro).not.toHaveBeenCalled();
      expect(driver.select).not.toHaveBeenCalled();
      expect(driver.text).not.toHaveBeenCalled();
      expect(driver.confirm).not.toHaveBeenCalled();
    });
  });

  describe('resolveInitInput', () => {
    it('prompts for trunk options including squash default without asking for develop branch', async () => {
      const driver = createMockDriver({
        select: vi.fn().mockResolvedValue('trunk'),
        text: vi.fn().mockResolvedValue('main'),
        confirm: vi
          .fn()
          .mockResolvedValueOnce(true)
          .mockResolvedValueOnce(true),
      });

      const result = await resolveInitInput({}, true, driver);

      expect(result).toEqual({
        strategy: 'trunk',
        main: 'main',
        keepBranches: false,
        squash: true,
      });
      expect(driver.intro).toHaveBeenCalledWith('gfc init');
      expect(driver.select).toHaveBeenCalledTimes(1);
      expect(driver.text).toHaveBeenCalledTimes(1);
      expect(driver.confirm).toHaveBeenCalledTimes(2);
    });

    it('prompts for develop branch only for gitflow and respects pre-supplied flags', async () => {
      const driver = createMockDriver({
        text: vi.fn().mockResolvedValue('dev'),
      });

      const result = await resolveInitInput(
        {
          strategy: 'gitflow',
          main: 'master',
          keepBranches: true,
          squash: false,
        },
        true,
        driver,
      );

      expect(result).toEqual({
        strategy: 'gitflow',
        main: 'master',
        develop: 'dev',
        keepBranches: true,
        squash: false,
      });
      expect(driver.select).not.toHaveBeenCalled();
      expect(driver.text).toHaveBeenCalledTimes(1);
      expect(driver.confirm).not.toHaveBeenCalled();
    });

    it('throws UserCancelledError when user cancels selection', async () => {
      const driver = createMockDriver({
        select: vi.fn().mockResolvedValue(CANCEL),
      });

      await expect(resolveInitInput({}, true, driver)).rejects.toBeInstanceOf(
        UserCancelledError,
      );
    });
  });

  describe('resolveStartInput', () => {
    it('skips prompting when name is already supplied', async () => {
      const driver = createMockDriver();
      const result = await resolveStartInput(
        'feature',
        'auth-jwt',
        true,
        driver,
      );

      expect(result).toBe('auth-jwt');
      expect(driver.text).not.toHaveBeenCalled();
    });

    it('prompts and trims input when name is missing', async () => {
      const driver = createMockDriver({
        text: vi.fn().mockResolvedValue('  1.2.0  '),
      });

      const result = await resolveStartInput(
        'release',
        undefined,
        true,
        driver,
      );

      expect(result).toBe('1.2.0');
      expect(driver.text).toHaveBeenCalledTimes(1);
    });

    it('throws UserCancelledError on cancel', async () => {
      const driver = createMockDriver({
        text: vi.fn().mockResolvedValue(CANCEL),
      });

      await expect(
        resolveStartInput('hotfix', undefined, true, driver),
      ).rejects.toBeInstanceOf(UserCancelledError);
    });
  });

  describe('confirmFinish, confirmAbort, and confirmSync', () => {
    it('resolves when confirmed and throws UserCancelledError when declined or cancelled', async () => {
      const yesDriver = createMockDriver({
        confirm: vi.fn().mockResolvedValue(true),
      });
      await expect(
        confirmFinish('feature', 'feature/a', true, yesDriver),
      ).resolves.toBeUndefined();
      await expect(
        confirmAbort('HOTFIX_FINISH', 'hotfix/1.0.1', true, yesDriver),
      ).resolves.toBeUndefined();
      await expect(
        confirmSync(
          'feature/a',
          { pull: true, pullSource: true },
          true,
          yesDriver,
        ),
      ).resolves.toBeUndefined();

      const noDriver = createMockDriver({
        confirm: vi.fn().mockResolvedValue(false),
      });
      await expect(
        confirmFinish('feature', 'feature/a', true, noDriver),
      ).rejects.toBeInstanceOf(UserCancelledError);
      await expect(
        confirmAbort('HOTFIX_FINISH', 'hotfix/1.0.1', true, noDriver),
      ).rejects.toBeInstanceOf(UserCancelledError);
      await expect(
        confirmSync('feature/a', {}, true, noDriver),
      ).rejects.toBeInstanceOf(UserCancelledError);

      const cancelDriver = createMockDriver({
        confirm: vi.fn().mockResolvedValue(CANCEL),
      });
      await expect(
        confirmFinish('feature', 'feature/a', true, cancelDriver),
      ).rejects.toBeInstanceOf(UserCancelledError);
      await expect(
        confirmSync('feature/a', {}, true, cancelDriver),
      ).rejects.toBeInstanceOf(UserCancelledError);
    });

    it('resolves custom squash commit message or preserves full default when unchanged', async () => {
      const acceptDefaultDriver = createMockDriver({
        text: vi.fn().mockResolvedValue('feat: default title'),
      });
      expect(
        await resolveSquashMessage(
          'feat: default title',
          undefined,
          true,
          acceptDefaultDriver,
        ),
      ).toBeUndefined();

      const customDriver = createMockDriver({
        text: vi.fn().mockResolvedValue('  feat(auth): custom title  '),
      });
      expect(
        await resolveSquashMessage(
          'feat: default title',
          undefined,
          true,
          customDriver,
        ),
      ).toBe('feat(auth): custom title');

      const cancelDriver = createMockDriver({
        text: vi.fn().mockResolvedValue(CANCEL),
      });
      await expect(
        resolveSquashMessage(
          'feat: default title',
          undefined,
          true,
          cancelDriver,
        ),
      ).rejects.toBeInstanceOf(UserCancelledError);
    });
  });
});
