import { toCents } from './reportAmounts';

// Spending is positive, so a negative net means refunds exceeded it.
export const isNetRefund = (spending: number): boolean => toCents(spending) < 0;

// Spending is shown without a sign and money in with a plus: "$20.00", "+$20.00".
export const formatSpending = (
  spending: number,
  formatMagnitude: (magnitude: number) => string = (magnitude) => `$${magnitude.toFixed(2)}`
): string => `${isNetRefund(spending) ? '+' : ''}${formatMagnitude(Math.abs(spending))}`;
