import { Suspense } from 'react';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import PageLoader from '@components/PageLoader/PageLoader';
import Unauthorized from '@components/Unauthorized/Unauthorized';
import ConnectConfirm from './ConnectConfirm';
import { START_FROM_ASSISTANT_MESSAGE } from './_utils/constants';

interface ConnectPageProps {
  searchParams: Promise<{ external_auth_id?: string | string[] }>;
}

async function ConnectLoader({ searchParams }: ConnectPageProps) {
  // Signed-out visitors never get here: the proxy already sent them to sign-in.
  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const { external_auth_id: externalAuthId } = await searchParams;
  if (typeof externalAuthId !== 'string' || !externalAuthId) return <p>{START_FROM_ASSISTANT_MESSAGE}</p>;

  return <ConnectConfirm email={user.email} externalAuthId={externalAuthId} />;
}

export default function ConnectPage({ searchParams }: ConnectPageProps) {
  return (
    <div className="flex flex-col gap-4 p-4 md:p-6 max-w-xl">
      <h1 className="text-2xl font-semibold">Connect an AI assistant</h1>
      <Suspense fallback={<PageLoader />}>
        <ConnectLoader searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
