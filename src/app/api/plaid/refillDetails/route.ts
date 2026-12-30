import prisma from '@lib/prisma/prismaClient';
import { refillDetailsForAccount } from '@lib/plaid/details/refill';
import { NextResponse } from 'next/server';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import { isUuid } from '@lib/validation/uuidSchemas';
import { toLoggableError } from 'utils/errorLogging';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await getAuthorizedSessionUser();

    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const plaidAccountId: unknown = body?.plaidAccountId;
    const dryRun: unknown = body?.dryRun;

    if (!isUuid(plaidAccountId)) {
      return NextResponse.json({ success: false, error: 'Invalid plaidAccountId' }, { status: 400 });
    }

    // Never defaulted: a missing value must not start a real refill.
    if (typeof dryRun !== 'boolean') {
      return NextResponse.json({ success: false, error: 'Invalid dryRun' }, { status: 400 });
    }

    // The userId filter is mandatory — one user must never refill another user's item.
    const account = await prisma.plaidAccount.findFirst({
      where: { id: plaidAccountId, userId: user.id },
      select: { id: true, userId: true, accessToken: true },
    });

    if (!account) {
      return NextResponse.json({ success: false, error: 'Connection not found' }, { status: 404 });
    }

    const result = await refillDetailsForAccount(account, { dryRun });

    return NextResponse.json({ success: true, result });
  } catch (error: unknown) {
    console.error('Plaid details refill error:', toLoggableError(error));
    const code = (error as { response?: { data?: { error_code?: string } } })?.response?.data?.error_code;

    return NextResponse.json({ success: false, error: code ?? 'Refill failed' }, { status: 500 });
  }
}
