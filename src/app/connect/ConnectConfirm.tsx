'use client';

import { useActionState } from 'react';
import { Avatar, Button } from '@heroui/react';
import { useNavigateWithPending } from '@hooks/useNavigateWithPending';
import ConnectPermissions from './ConnectPermissions';
import { completeConnect } from './_utils/actions';
import { ONLY_IF_STARTED_NOTE, STAYS_CONNECTED_NOTE } from './_utils/constants';

interface ConnectConfirmProps {
  email: string;
  externalAuthId: string;
}

export default function ConnectConfirm({ email, externalAuthId }: ConnectConfirmProps) {
  const { navigate, isPending: isCancelling } = useNavigateWithPending();
  const [result, connect, isConnecting] = useActionState(() => completeConnect(externalAuthId, email), null);

  return (
    <form action={connect} className="flex flex-col gap-5">
      <div className="flex items-center gap-3 rounded-medium bg-default-100 p-3">
        <Avatar name={email} size="sm" className="shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 flex-col">
          <span className="text-xs text-default-500">Connecting as</span>
          <span className="break-all text-sm font-medium">{email}</span>
        </div>
      </div>

      <ConnectPermissions />

      <p className="text-xs text-default-500">
        {STAYS_CONNECTED_NOTE} <span className="font-medium text-foreground">{ONLY_IF_STARTED_NOTE}</span>
      </p>

      {result && (
        <p role="alert" className="rounded-medium bg-danger/10 p-3 text-sm text-danger">
          {result.error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button
          fullWidth
          size="lg"
          variant="bordered"
          isLoading={isCancelling}
          isDisabled={isConnecting}
          onPress={() => navigate('/')}
        >
          Cancel
        </Button>
        <Button fullWidth size="lg" type="submit" color="primary" isLoading={isConnecting} isDisabled={isCancelling}>
          Continue
        </Button>
      </div>
    </form>
  );
}
