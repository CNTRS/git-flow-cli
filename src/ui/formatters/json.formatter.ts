import type { CliResponse } from '../../application/responses.js';

export function formatJson(response: CliResponse): string {
  return JSON.stringify(response, null, 2);
}
