import { Suspense } from 'react';
import Image from 'next/image';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import eyeImg from '@components/navbar/eyeImg.png';
import PageLoader from '@components/PageLoader/PageLoader';
import Unauthorized from '@components/Unauthorized/Unauthorized';
import ConnectConfirm from './ConnectConfirm';
import { AssistantIcon } from './ConnectIcons';
import { CONNECT_SUBTITLE, CONNECT_TITLE, START_FROM_ASSISTANT_MESSAGE } from './_utils/constants';

interface ConnectPageProps {
  searchParams: Promise<{ external_auth_id?: string | string[] }>;
}

async function ConnectLoader({ searchParams }: ConnectPageProps) {
  // Signed-out visitors never get here: the proxy already sent them to sign-in.
  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const { external_auth_id: externalAuthId } = await searchParams;
  if (typeof externalAuthId !== 'string' || !externalAuthId) {
    return <p className="text-center text-sm text-default-500">{START_FROM_ASSISTANT_MESSAGE}</p>;
  }

  return <ConnectConfirm email={user.email} externalAuthId={externalAuthId} />;
}

const TILE = 'grid size-14 place-items-center rounded-large border border-divider bg-content1';

// MoneyEye on one side, an unnamed assistant on the other.
function ConnectionMark() {
  return (
    <div aria-hidden="true" className="flex items-center gap-3">
      <span className={TILE}>
        <Image src={eyeImg} alt="" width={36} height={36} />
      </span>
      <span className="flex gap-1">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="size-1.5 rounded-full bg-default-300" />
        ))}
      </span>
      <span className={`${TILE} text-primary`}>
        <AssistantIcon className="size-7" />
      </span>
    </div>
  );
}

export default function ConnectPage({ searchParams }: ConnectPageProps) {
  return (
    <div className="flex min-h-[calc(100dvh-10rem)] items-center justify-center">
      <main className="flex w-full max-w-md flex-col gap-6 rounded-large border border-divider bg-content1 p-6 shadow-medium sm:p-8">
        <header className="flex flex-col items-center gap-4 text-center">
          <ConnectionMark />
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold">{CONNECT_TITLE}</h1>
            <p className="text-sm text-default-500">{CONNECT_SUBTITLE}</p>
          </div>
        </header>
        <Suspense fallback={<PageLoader />}>
          <ConnectLoader searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
