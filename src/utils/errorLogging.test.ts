import { describe, expect, it } from 'vitest';
import { Prisma } from '@generated/prisma/client';
import { toLoggableError } from './errorLogging';

const clientVersion = '7.0.0';

describe('toLoggableError', () => {
  it('keeps only the name of a Prisma validation error, whose message holds the data', () => {
    const error = new Prisma.PrismaClientValidationError('Argument `raw`: "SQ *MERCHANT"', { clientVersion });

    expect(toLoggableError(error)).toStrictEqual({ name: 'PrismaClientValidationError' });
  });

  it.each([
    ['another Prisma error', new Prisma.PrismaClientKnownRequestError('Not found', { code: 'P2025', clientVersion })],
    ['a plain error', new Error('down')],
    ['a thrown text', 'down'],
    ['null', null],
  ])('passes %s through', (_name, error) => {
    expect(toLoggableError(error)).toBe(error);
  });

  it('keeps only the response of a Plaid error, not its secrets', () => {
    const response = { status: 400, data: { error_code: 'ITEM_LOGIN_REQUIRED' } };
    const error = { isAxiosError: true, message: 'failed', config: { data: 'access_token' }, response };

    expect(toLoggableError(error)).toStrictEqual({ message: 'failed', ...response });
  });
});
