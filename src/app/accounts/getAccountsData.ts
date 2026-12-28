import { cacheTag, cacheLife } from 'next/cache'
import { plaidClient } from '@lib/plaid'
import { decryptSecret } from '@lib/crypto/decryptSecret'
import { accountsCacheTag } from '@lib/plaid/accountsCacheTag'
import prisma from '@lib/prisma/prismaClient'
import { toLoggableError } from 'utils/errorLogging'
import type { AccountsPageProps, AccountType, AccountWithErrors, ConnectionType } from './types'

// Per-user data in a cache shared by all server instances. `userId` is the cache key, so
// callers must pass the id of the authenticated user, never one from request input.
// Access tokens are read inside and must not be added to the arguments or the result.
export async function getAccountsData(userId: string): Promise<AccountsPageProps> {
  'use cache: remote'
  cacheTag(accountsCacheTag(userId))

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accounts: { select: { id: true, institutionName: true, accessToken: true } } },
  })

  const plaidAccounts = user?.accounts ?? []

  if (plaidAccounts.length === 0) {
    cacheLife('accounts')
    return { accounts: [], connections: [], accountsWithErrors: [] }
  }

  const results = await Promise.all(
    plaidAccounts.map(async (account) => {
      try {
        const res = await plaidClient.accountsGet({
          access_token: decryptSecret(account.accessToken),
        })
        return {
          success: true as const,
          account: {
            institutionName: account.institutionName,
            accounts: res.data.accounts.map(({ account_id, name, type, mask }) => ({
              account_id,
              name,
              type,
              mask,
            })),
          },
        }
      } catch (error: any) {
        // Not an answer from Plaid, e.g. a wrong PLAID_TOKEN_ENCRYPTION_KEY.
        if (!error?.response) console.error('getAccountsData failed', toLoggableError(error))
        return {
          success: false as const,
          account: {
            institutionName: account.institutionName,
            accounts: [],
          },
          error: {
            institutionName: account.institutionName,
            plaidAccountId: account.id,
            error: error?.response?.data?.error_code ?? 'UNKNOWN_ERROR',
          },
        }
      }
    })
  )

  const accounts: AccountType[] = results.map((r) => r.account)
  const accountsWithErrors: AccountWithErrors[] = results
    .filter((r): r is Extract<typeof r, { success: false }> => !r.success)
    .map((r) => r.error)

  // Only one cacheLife call may run per invocation. Errors get a short lifetime so a
  // transient Plaid failure doesn't pin "Needs Update" for the full 'accounts' window.
  if (accountsWithErrors.length > 0) {
    cacheLife({ stale: 30, revalidate: 60, expire: 300 })
  } else {
    cacheLife('accounts')
  }

  const connections: ConnectionType[] = plaidAccounts.map((a) => ({
    plaidAccountId: a.id,
    institutionName: a.institutionName,
  }))

  return { accounts, connections, accountsWithErrors }
}
