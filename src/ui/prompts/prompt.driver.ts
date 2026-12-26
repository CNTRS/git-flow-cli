import * as clack from '@clack/prompts';

export class UserCancelledError extends Error {
  constructor(message = 'Operation cancelled.') {
    super(message);
    this.name = 'UserCancelledError';
  }
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export interface SelectPromptParams<T extends string> {
  message: string;
  options: SelectOption<T>[];
  initialValue?: T;
}

export interface TextPromptParams {
  message: string;
  placeholder?: string;
  defaultValue?: string;
  validate?: (value: string | undefined) => string | Error | undefined;
}

export interface ConfirmPromptParams {
  message: string;
  initialValue?: boolean;
}

export interface PromptDriver {
  intro(title: string): void;
  outro(message: string): void;
  cancel(message: string): void;
  select<T extends string>(params: SelectPromptParams<T>): Promise<T | symbol>;
  text(params: TextPromptParams): Promise<string | symbol>;
  confirm(params: ConfirmPromptParams): Promise<boolean | symbol>;
  isCancel(value: unknown): value is symbol;
}

export const clackPromptDriver: PromptDriver = {
  intro: (title) => clack.intro(title),
  outro: (message) => clack.outro(message),
  cancel: (message) => clack.cancel(message),
  select: <T extends string>(params: SelectPromptParams<T>) =>
    clack.select<T>({
      message: params.message,
      options: params.options as clack.Option<T>[],
      initialValue: params.initialValue,
    }),
  text: (params) => clack.text(params),
  confirm: (params) => clack.confirm(params),
  isCancel: (value): value is symbol => clack.isCancel(value),
};
