import type { EffectiveSpending, EffectiveTransaction } from '@lib/spending/types';

export const effectiveRow = (n: number, overrides: Partial<EffectiveTransaction> = {}): EffectiveTransaction => ({
  id: `row-${n}`,
  transactionId: `tx-${n}`,
  date: '2026-11-10',
  name: `Purchase ${n}`,
  merchant: null,
  institution: null,
  pending: false,
  category: 'Groceries',
  amount: 10,
  source: 'live',
  ...overrides,
});

/** What the data layer returns for the given rows. */
export const spendingOf = (
  transactions: EffectiveTransaction[] = [],
  incompleteMonths: string[] = []
): EffectiveSpending => ({ transactions, incompleteMonths });

/** What the token verifier returns for a signed-in user. In tests the bearer token is the user id. */
export const authInfoFor = (userId: string) => ({
  token: userId,
  clientId: 'client-1',
  scopes: ['mcp:read'],
  extra: { userId },
});
