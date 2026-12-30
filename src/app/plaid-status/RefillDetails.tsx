'use client';

import React, { useState } from 'react';
import { Button, Chip } from '@heroui/react';
import { useToast } from '@hooks/useToast';
import type { FillField, RefillResult } from '@lib/plaid/details/types';
import type { ItemStatus } from '@lib/plaid/status/types';
import { refillDetails } from './_utils/api';
import { MIN_MATCH_RATE, fillFieldLabels } from './_utils/constants';
import { canFill, hasTooFewMatches } from './_utils/refill';

const fillFields = Object.keys(fillFieldLabels) as FillField[];

const RefillSummary = ({ result }: { result: RefillResult }) => {
  const { dryRun, syncedFilled, syncedCandidates, reportCandidates, plaidReturned } = result;
  const { syncedMatched, reportMatched, written } = result;
  const matched = syncedMatched + reportMatched;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-gray-600">
        {syncedFilled} synced transactions already had details. Without details: {syncedCandidates} synced,{' '}
        {reportCandidates} report rows not among this bank&apos;s transactions. Plaid returned {plaidReturned} and
        matched {syncedMatched} synced, {reportMatched} in reports.
        {!dryRun && ` Saved details for ${written}.`}
      </p>
      {matched > 0 && (
        <div className="flex flex-wrap gap-2">
          {fillFields.map((field) => (
            <Chip key={field} variant="flat" size="sm">
              {fillFieldLabels[field]}: {result.filled[field]} of {matched}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
};

const ConnectionRefill = ({ plaidAccountId, institutionName }: ItemStatus) => {
  const { successToast, errorToast } = useToast();
  const [result, setResult] = useState<RefillResult | null>(null);
  const [running, setRunning] = useState<'check' | 'fill' | null>(null);

  const run = async (dryRun: boolean) => {
    setRunning(dryRun ? 'check' : 'fill');
    setResult(null);
    try {
      const next = await refillDetails(plaidAccountId, dryRun);
      setResult(next);
      if (!dryRun) successToast(`Saved details for ${next.written} transactions`);
    } catch (error) {
      errorToast(error instanceof Error ? error.message : 'Failed to refill details');
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">{institutionName}</p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="flat"
          isLoading={running === 'check'}
          isDisabled={running !== null}
          onPress={() => run(true)}
        >
          Check
        </Button>
        <Button
          size="sm"
          color="primary"
          isLoading={running === 'fill'}
          isDisabled={running !== null || !result || !canFill(result)}
          onPress={() => run(false)}
        >
          Fill
        </Button>
      </div>
      {result && <RefillSummary result={result} />}
      {result?.dryRun && hasTooFewMatches(result) && (
        <p className="text-sm text-danger">
          Fewer than {MIN_MATCH_RATE * 100}% of the transactions Plaid returned are ours, so filling is turned off.
          Press &quot;Sync now&quot; for this bank, then check again.
        </p>
      )}
    </div>
  );
};

export default function RefillDetails({ connections }: { connections: ItemStatus[] }) {
  return (
    <section className="flex flex-col gap-4 mt-8">
      <h3 className="text-xl font-semibold">Transaction details</h3>
      <p className="text-sm text-gray-600">
        Asks Plaid for the logo, location and other details of transactions saved before we stored them. Check changes
        nothing. Fill only adds the missing details; amounts, categories and reports stay as they are.
      </p>
      {connections.map((connection) => (
        <ConnectionRefill key={connection.plaidAccountId} {...connection} />
      ))}
    </section>
  );
}
