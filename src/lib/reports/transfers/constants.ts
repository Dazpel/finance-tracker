// Legacy Plaid category segments (lowercased) that unambiguously mean money
// moving between the user's own accounts. Deliberately narrow: 'Transfer /
// Credit', 'Transfer / Debit', 'Transfer / Deposit', 'Transfer / Payroll' and
// 'Transfer / Third Party' (Venmo/Zelle/PayPal) are NOT listed because they can
// be income or spending with other people.
export const OWN_ACCOUNT_TRANSFER_SEGMENTS: readonly string[] = [
  'internal account transfer',
  'account transfer',
  'keep the change savings program',
  'save as you go',
];

// Paying off a credit card: the spending was already counted when the card
// was swiped, so counting the payment again double-counts it.
export const CREDIT_CARD_PAYMENT_SEGMENT = 'credit card';

// Legacy roots under which a 'Credit Card' segment means a card payment
// (['Payment', 'Credit Card'], or a 'Transfer / ... / Credit Card' variant).
export const CARD_PAYMENT_ROOTS: readonly string[] = ['payment', 'transfer'];

export const TRANSFER_ROOT = 'transfer';
