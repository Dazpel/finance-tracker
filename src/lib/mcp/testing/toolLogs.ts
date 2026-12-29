import { vi } from 'vitest';

const toLines = (calls: unknown[][]) => calls.map((args) => args.map(String).join(' '));

/** Silences the console and returns what was written to it, one string per call. */
export function spyOnToolLogs() {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});

  return {
    infoLines: () => toLines(info.mock.calls),
    errorLines: () => toLines(error.mock.calls),
    restore: () => {
      info.mockRestore();
      error.mockRestore();
    },
  };
}
