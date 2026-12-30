'use server'

import { revalidateTag } from 'next/cache'
import { plaidClient } from '@lib/plaid'
import { decryptSecret } from '@lib/crypto/decryptSecret'
import { encryptSecret } from '@lib/crypto/encryptSecret'
import { getEncryptionKey } from '@lib/crypto/getEncryptionKey'
import { accountsCacheTag } from '@lib/plaid/accountsCacheTag'
import { deleteUnreferencedDetails } from '@lib/plaid/details/cleanup'
import prisma from '@lib/prisma/prismaClient'
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser'
import { isUuid } from '@lib/validation/uuidSchemas'
import { toLoggableError } from 'utils/errorLogging'

// Server action arguments come from the network; their types are not enforced at runtime.
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0

export async function addAccountAction(publicToken: string, institutionName: string) {
  const user = await getAuthorizedSessionUser()
  if (!user) {
    return { success: false, error: 'Not authenticated' }
  }

  if (!isNonEmptyString(publicToken) || !isNonEmptyString(institutionName)) {
    return { success: false, error: 'Failed to add account' }
  }

  try {
    // Fail before the exchange: it creates a live connection that we could not save.
    getEncryptionKey()
    const exchangeResponse = await plaidClient.itemPublicTokenExchange({
      public_token: publicToken,
    })
    const accessToken = exchangeResponse.data.access_token
    const itemId = exchangeResponse.data.item_id

    if (!accessToken || !itemId) {
      return { success: false, error: 'Access token or Item Id not found' }
    }

    // itemId is globally unique, so the upsert's update branch could overwrite a
    // row owned by another user. Same check as /api/mobile/plaid/exchange-public-token.
    const existing = await prisma.plaidAccount.findUnique({
      where: { itemId },
      select: { userId: true },
    })
    if (existing && existing.userId !== user.id) {
      return { success: false, error: 'Account already linked' }
    }

    const encryptedToken = encryptSecret(accessToken)
    await prisma.plaidAccount.upsert({
      where: { itemId },
      create: { institutionName, accessToken: encryptedToken, itemId, userId: user.id },
      update: { institutionName, accessToken: encryptedToken },
    })

    revalidateTag(accountsCacheTag(user.id), { expire: 0 })

    return { success: true }
  } catch (error) {
    console.error('addAccountAction failed', toLoggableError(error))
    return { success: false, error: 'Failed to add account' }
  }
}

// Plaid update mode repairs an existing Item without a token exchange, so nothing else
// invalidates getAccountsData's cached result (which still holds the pre-update error).
export async function refreshAccountsAction() {
  const user = await getAuthorizedSessionUser()
  if (!user) {
    return { success: false, error: 'Not authenticated' }
  }

  revalidateTag(accountsCacheTag(user.id), { expire: 0 })

  return { success: true }
}

export async function removeAccountAction(plaidAccountId: string) {
  const user = await getAuthorizedSessionUser()
  if (!user) {
    return { success: false, error: 'Not authenticated' }
  }

  if (!isUuid(plaidAccountId)) {
    return { success: false, error: 'Connection not found' }
  }

  try {
    const ownedAccount = await prisma.plaidAccount.findFirst({
      where: { id: plaidAccountId, userId: user.id },
      select: { id: true, accessToken: true },
    })

    if (!ownedAccount) {
      return { success: false, error: 'Connection not found' }
    }

    const response = await plaidClient.itemRemove({
      access_token: decryptSecret(ownedAccount.accessToken),
    })

    if (!response.data.request_id) {
      return { success: false, error: 'Connection not removed' }
    }

    // Deleting a PlaidAccount cascades automatically to SyncedTransaction and PlaidCursor
    // via DB constraints — no manual cleanup of those tables needed.
    await prisma.plaidAccount.deleteMany({
      where: { id: plaidAccountId, userId: user.id },
    })

    revalidateTag(accountsCacheTag(user.id), { expire: 0 })

    await deleteUnreferencedDetails(user.id).catch((error) =>
      console.error(
        'removeAccountAction details cleanup failed for user=%s connection=%s:',
        user.id,
        plaidAccountId,
        toLoggableError(error)
      )
    )

    return { success: true }
  } catch (error) {
    console.error('removeAccountAction failed', toLoggableError(error))
    return { success: false, error: 'Failed to remove account' }
  }
}
