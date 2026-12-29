import type { ServerContext } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { getMcpUserId } from './getMcpUserId';

const contextWith = (http?: { authInfo?: unknown }) => ({ http }) as unknown as ServerContext;
const authInfo = { token: 't', clientId: 'client-1', scopes: ['mcp:read'] };

describe('getMcpUserId', () => {
  it('returns the user id from the verified token', () => {
    expect(getMcpUserId(contextWith({ authInfo: { ...authInfo, extra: { userId: 'user-1' } } }))).toBe('user-1');
  });

  it.each([
    ['no HTTP context', undefined],
    ['no auth info', {}],
    ['no extra data', { authInfo }],
    ['an empty user id', { authInfo: { ...authInfo, extra: { userId: '' } } }],
    ['a user id that is not a string', { authInfo: { ...authInfo, extra: { userId: 1 } } }],
  ])('throws with %s', (_, http) => {
    expect(() => getMcpUserId(contextWith(http))).toThrow('no authenticated user');
  });
});
