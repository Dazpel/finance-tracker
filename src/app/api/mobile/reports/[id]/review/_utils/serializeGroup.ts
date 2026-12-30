import {
  serializeTransaction,
  type SerializedCategoryTransactionSynced,
} from '@api/mobile/category-transactions/_utils/serialize';
import type { ReviewGroup } from '@lib/reports/review/types';

export type SerializedReviewGroup = Omit<ReviewGroup, 'rows'> & {
  transactions: SerializedCategoryTransactionSynced[];
};

export function serializeGroup({ id, merchant, category, total, rows }: ReviewGroup): SerializedReviewGroup {
  return { id, merchant, category, total, transactions: rows.map(serializeTransaction) };
}
