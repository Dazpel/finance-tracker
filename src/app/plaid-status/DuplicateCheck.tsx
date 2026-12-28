'use client';

import React, { useLayoutEffect, useState } from 'react';
import { Button, Chip, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@heroui/react';
import { useToast } from '@hooks/useToast';
import type { CheckedCopy, DuplicateCheckConnection } from '@lib/plaid/duplicates/types';
import { fetchDuplicateCheck } from './_utils/api';
import { verdictInfo } from './_utils/constants';
import { authorizedRepeatsDate, buildTicketText, countAuthorizedDates } from './_utils/ticket';

const CopyDetails = ({ copy }: { copy: CheckedCopy }) => (
  <div className="flex flex-col">
    <span>
      {copy.date}
      {copy.hidden && ' (hidden)'}
    </span>
    {copy.plaid?.authorizedDate && (
      <span className="text-xs text-gray-600">Authorized {copy.plaid.authorizedDate}</span>
    )}
    <span className="text-xs text-gray-600">Saved {new Date(copy.savedAt).toLocaleDateString()}</span>
    <span className="text-xs text-gray-600 font-mono break-all select-all">{copy.transactionId}</span>
  </div>
);

const ConnectionResult = ({ connection }: { connection: DuplicateCheckConnection }) => {
  const { institutionName, pairsFound, pairsCountedTwice, pairsHidden, error, pairs } = connection;
  const { successToast, errorToast } = useToast();
  const authorized = countAuthorizedDates(pairs);
  const pairsLeftOut = pairsFound - pairsCountedTwice - pairsHidden;

  const copyTicket = async () => {
    try {
      await navigator.clipboard.writeText(buildTicketText(connection));
      successToast('Ticket details copied');
    } catch {
      errorToast('Could not copy the ticket details');
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">
        {institutionName}: {pairsCountedTwice} counted twice, {pairsHidden} already hidden
        {pairsLeftOut > 0 && `, ${pairsLeftOut} left out of reports as transfers`}
      </p>
      {error && <p className="text-sm text-danger">Plaid could not be checked: {error}</p>}
      {pairs.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            {Object.entries(verdictInfo).map(([verdict, { label, color }]) => {
              const count = pairs.filter((pair) => pair.verdict === verdict).length;
              return count > 0 ? (
                <Chip key={verdict} color={color} variant="flat" size="sm">
                  {label}: {count}
                </Chip>
              ) : null;
            })}
          </div>
          <p className="text-sm text-gray-600">
            Authorized date: same on both copies in {authorized.same}, different in {authorized.different}, missing in{' '}
            {authorized.missing}.
            {authorizedRepeatsDate(pairs) && ' It only repeats each copy’s own date, so it proves nothing here.'}
          </p>
          <Button size="sm" variant="flat" className="w-fit" onPress={copyTicket}>
            Copy ticket details
          </Button>
          <Table aria-label={`Possible duplicates at ${institutionName}`}>
            <TableHeader>
              <TableColumn>TRANSACTION</TableColumn>
              <TableColumn>FIRST COPY</TableColumn>
              <TableColumn>LATE COPY</TableColumn>
              <TableColumn>IN PLAID NOW</TableColumn>
            </TableHeader>
            <TableBody>
              {pairs.map(({ name, amount, original, lateCopy, verdict }) => (
                <TableRow key={lateCopy.transactionId}>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{name}</span>
                      <span className="text-xs text-gray-600">${amount.toFixed(2)}</span>
                    </div>
                  </TableCell>
                  <TableCell><CopyDetails copy={original} /></TableCell>
                  <TableCell><CopyDetails copy={lateCopy} /></TableCell>
                  <TableCell>
                    <Chip color={verdictInfo[verdict].color} variant="flat" size="sm">
                      {verdictInfo[verdict].label}
                    </Chip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
};

export default function DuplicateCheck() {
  const { errorToast } = useToast();
  const [connections, setConnections] = useState<DuplicateCheckConnection[] | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  // Same as PlaidStatusPage: Next keeps the page mounted, so drop old results on hide.
  useLayoutEffect(() => {
    return () => setConnections(null);
  }, []);

  const runCheck = async () => {
    setIsChecking(true);
    setConnections(null);
    try {
      setConnections(await fetchDuplicateCheck());
    } catch (error) {
      errorToast(error instanceof Error ? error.message : 'Failed to check duplicates');
    } finally {
      setIsChecking(false);
    }
  };

  const withFindings = connections?.filter(({ pairsFound }) => pairsFound > 0) ?? [];

  return (
    <section className="flex flex-col gap-4 mt-8">
      <h3 className="text-xl font-semibold">Duplicate transactions</h3>
      <p className="text-sm text-gray-600">
        Finds purchases that were saved a second time 10 to 21 days later, and asks Plaid which copies it still has.
        Hidden copies are listed too, but reports do not count them. Nothing is changed.
      </p>
      <Button color="primary" className="w-fit" isLoading={isChecking} onPress={runCheck}>
        Check duplicates
      </Button>
      {connections && withFindings.length === 0 && (
        <p className="text-sm text-gray-500">No duplicates of this kind found.</p>
      )}
      {withFindings.map((connection) => (
        <ConnectionResult key={connection.plaidAccountId} connection={connection} />
      ))}
    </section>
  );
}
