'use client';

import { useActionState } from 'react';
import { Button } from '@heroui/react';
import { useNavigateWithPending } from '@hooks/useNavigateWithPending';
import { completeConnect } from './_utils/actions';
import { getConfirmMessage } from './_utils/constants';

interface ConnectConfirmProps {
  email: string;
  externalAuthId: string;
}

export default function ConnectConfirm({ email, externalAuthId }: ConnectConfirmProps) {
  const { navigate, isPending: isCancelling } = useNavigateWithPending();
  const [result, connect, isConnecting] = useActionState(() => completeConnect(externalAuthId, email), null);

  return (
    <form action={connect} className="flex flex-col gap-4">
      <p>{getConfirmMessage(email)}</p>
      {result && (
        <p role="alert" className="text-sm text-danger">
          {result.error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" color="primary" isLoading={isConnecting} isDisabled={isCancelling}>
          Continue
        </Button>
        <Button variant="flat" isLoading={isCancelling} isDisabled={isConnecting} onPress={() => navigate('/')}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
