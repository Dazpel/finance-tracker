import type { CheckedCopy, CheckedPair, DuplicateCheckConnection } from '@lib/plaid/duplicates/types';

type AuthorizedDateCount = { same: number; different: number; missing: number };

// Two copies authorized on the same day are most likely one purchase.
export const countAuthorizedDates = (pairs: CheckedPair[]): AuthorizedDateCount => {
  const count: AuthorizedDateCount = { same: 0, different: 0, missing: 0 };
  for (const { original, lateCopy } of pairs) {
    const first = original.plaid?.authorizedDate;
    const second = lateCopy.plaid?.authorizedDate;
    if (!first || !second) count.missing += 1;
    else if (first === second) count.same += 1;
    else count.different += 1;
  }
  return count;
};

// When authorized_date only repeats each copy's own date, a difference between the two
// copies says nothing about whether they are one purchase.
export const authorizedRepeatsDate = (pairs: CheckedPair[]): boolean => {
  const copies = pairs.flatMap(({ original, lateCopy }) => [original.plaid, lateCopy.plaid]);
  return copies.length > 0 && copies.every((plaid) => plaid !== null && plaid.authorizedDate === plaid.date);
};

const describeCopy = (label: string, { transactionId, savedAt, plaid }: CheckedCopy): string => {
  const lines = [`   ${label}: transaction_id ${transactionId}`, `      first seen by us: ${savedAt}`];
  if (!plaid) return [...lines, '      no longer returned by /transactions/get'].join('\n');
  return [
    ...lines,
    `      date: ${plaid.date} | authorized_date: ${plaid.authorizedDate ?? 'null'}`,
    `      amount: ${plaid.amount} ${plaid.currency ?? ''}`.trimEnd(),
    `      pending: ${plaid.pending} | pending_transaction_id: ${plaid.pendingTransactionId ?? 'null'}`,
    `      original_description: ${plaid.originalDescription ?? 'null'}`,
  ].join('\n');
};

// Text for a Plaid support ticket. Says only what the check found; whether the
// statement shows one charge is left for the user to confirm.
export const buildTicketText = ({ institutionName, source, pairs }: DuplicateCheckConnection): string => {
  const both = pairs.filter(({ verdict }) => verdict === 'both').length;
  const authorized = countAuthorizedDates(pairs);
  const accountIds = [...new Set(pairs.map(({ accountId }) => accountId))];

  const header = [
    `Suspected duplicate transactions: ${institutionName}`,
    '',
    'Posted transactions are returned twice under different transaction_ids. The second copy',
    'first appears 10 to 21 days after the first one, with the same account, name and amount and no',
    'pending_transaction_id.',
    '',
    `item_id: ${source?.itemId ?? 'unknown'}`,
    `institution_id: ${source?.institutionId ?? 'unknown'}`,
    `account_id: ${accountIds.join(', ')}`,
    `/transactions/get request_id: ${source?.requestIds.join(', ') || 'unknown'}`,
    `Checked at: ${source?.checkedAt ?? 'unknown'}`,
    '',
    `Pairs found: ${pairs.length}. Both copies still returned: ${both}.`,
    `authorized_date: same in ${authorized.same}, different in ${authorized.different}, missing in ${authorized.missing}.`,
    ...(authorizedRepeatsDate(pairs)
      ? ['On every copy, authorized_date only repeats that copy\'s own date, so it does not separate them.']
      : []),
    'Bank statement shows one charge per pair: [confirm before sending]',
  ];
  const details = pairs.map(({ name, original, lateCopy }, index) =>
    [`${index + 1}. ${name}`, describeCopy('First copy', original), describeCopy('Late copy', lateCopy)].join('\n')
  );
  return [...header, '', ...details].join('\n');
};
