import type { CategorySource, SyncedTransaction } from '@generated/prisma/client';
import type { CarriedFields } from '../carryover/types';

// What a late copy is created with, on top of what Plaid sent.
export type LateCopyFields = Partial<CarriedFields>;

// What one sync run remembers about purchases whose first copy Plaid removed. It is not
// saved, so it does not reach the next run.
export type LateCopyRun = {
  // First copies removed before their late copy arrived.
  removedFirstCopies: Map<string, SyncedTransaction>;
  // Ids of late copies that took the place of a removed first copy.
  replacementIds: Set<string>;
};

export type SavedRow = {
  plaidAccountId: string;
  account_id: string;
  transaction_id: string;
  pending_transaction_id: string | null;
  // Left out for a row that is not saved yet.
  userSoftDeleted?: boolean;
  category?: string[];
  categorySource?: CategorySource | null;
  name: string;
  amount: number;
  date: string;
  createdAt: Date;
};

// How far apart the two copies may be saved for them to count as a pair.
export type LateCopyRule = {
  minSaveGapDays: number;
  maxSaveGapDays: number;
  // Only accept a first copy that is linked to its pending transaction.
  requireLinkedOriginal: boolean;
};

export type LateCopyPair = { original: SavedRow; lateCopy: SavedRow };

// Which of the two transaction ids Plaid still returns.
export type PairVerdict = 'both' | 'onlyOriginal' | 'onlyLateCopy' | 'neither';

// What Plaid returns now for one copy.
export type PlaidDetails = {
  amount: number;
  currency: string | null;
  date: string;
  authorizedDate: string | null;
  pending: boolean;
  pendingTransactionId: string | null;
  originalDescription: string | null;
};

// `plaid` is null when Plaid no longer returns this copy.
export type CheckedCopy = { transactionId: string; date: string; savedAt: string; hidden: boolean; plaid: PlaidDetails | null };

// Where the Plaid data came from, for a support ticket. Never holds the access token.
export type PlaidSource = {
  itemId: string | null;
  institutionId: string | null;
  requestIds: string[];
  checkedAt: string;
};

export type CheckedPair = {
  accountId: string;
  name: string;
  amount: number;
  original: CheckedCopy;
  lateCopy: CheckedCopy;
  verdict: PairVerdict;
  // Reports count both copies.
  countedTwice: boolean;
};

export type DuplicateCheckConnection = {
  plaidAccountId: string;
  institutionName: string;
  // Set when Plaid could not be asked; `pairs` is then empty, not "no duplicates".
  error: string | null;
  pairsFound: number;
  pairsCountedTwice: number;
  // At least one copy is hidden. The remaining pairs are transfers, which reports leave out.
  pairsHidden: number;
  // Null when Plaid was not asked or did not answer.
  source: PlaidSource | null;
  pairs: CheckedPair[];
};

export type DuplicateCheckResponse =
  | { success: true; connections: DuplicateCheckConnection[] }
  | { success: false; error: string };
