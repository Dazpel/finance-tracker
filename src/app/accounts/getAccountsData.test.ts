import { beforeEach, describe, expect, it, vi } from 'vitest'

const { cacheLife, cacheTag, accountsGet, findUnique } = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  accountsGet: vi.fn(),
  findUnique: vi.fn(),
}))

vi.mock('next/cache', () => ({ cacheLife, cacheTag }))
vi.mock('@lib/plaid', () => ({ plaidClient: { accountsGet } }))
vi.mock('@lib/prisma/prismaClient', () => ({ default: { user: { findUnique } } }))

import { getAccountsData } from './getAccountsData'

const item = (id: string) => ({ id, institutionName: `Bank ${id}`, accessToken: `token-${id}` })

describe('getAccountsData cache lifetime', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('uses the long accounts profile when every connection loads', async () => {
    findUnique.mockResolvedValue({ accounts: [item('a')] })
    accountsGet.mockResolvedValue({ data: { accounts: [] } })

    await getAccountsData('user-1')

    expect(cacheTag).toHaveBeenCalledWith('user-accounts-user-1')
    expect(cacheLife.mock.calls).toEqual([['accounts']])
  })

  it('uses a short lifetime when any connection fails', async () => {
    findUnique.mockResolvedValue({ accounts: [item('a'), item('b')] })
    accountsGet
      .mockResolvedValueOnce({ data: { accounts: [] } })
      .mockRejectedValueOnce({ response: { data: { error_code: 'INTERNAL_SERVER_ERROR' } } })

    const result = await getAccountsData('user-1')

    expect(result.accountsWithErrors).toHaveLength(1)
    expect(cacheLife.mock.calls).toEqual([[{ stale: 30, revalidate: 60, expire: 300 }]])
  })

  it('sets a lifetime when the user has no connections', async () => {
    findUnique.mockResolvedValue({ accounts: [] })

    await getAccountsData('user-1')

    expect(cacheLife.mock.calls).toEqual([['accounts']])
  })
})

describe('getAccountsData result', () => {
  const plaidAccount = {
    account_id: 'acc-1',
    name: 'Checking',
    official_name: 'Gold Checking',
    type: 'depository',
    subtype: 'checking',
    mask: '1234',
    balances: { available: 987.65, current: 1000.25, iso_currency_code: 'USD' },
    persistent_account_id: 'persistent-1',
  }

  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns only the account fields the app uses', async () => {
    findUnique.mockResolvedValue({ accounts: [item('a')] })
    accountsGet.mockResolvedValue({ data: { accounts: [plaidAccount], item: { item_id: 'item-1' } } })

    const result = await getAccountsData('user-1')

    expect(result).toEqual({
      accounts: [
        {
          institutionName: 'Bank a',
          accounts: [{ account_id: 'acc-1', name: 'Checking', type: 'depository', mask: '1234' }],
        },
      ],
      connections: [{ plaidAccountId: 'a', institutionName: 'Bank a' }],
      accountsWithErrors: [],
    })
  })

  it('never returns balances or access tokens, including for failed connections', async () => {
    findUnique.mockResolvedValue({ accounts: [item('a'), item('b')] })
    accountsGet.mockResolvedValueOnce({ data: { accounts: [plaidAccount] } }).mockRejectedValueOnce({
      config: { data: '{"access_token":"token-b"}' },
      response: { data: { error_code: 'ITEM_LOGIN_REQUIRED' } },
    })

    const serialized = JSON.stringify(await getAccountsData('user-1'))

    expect(accountsGet).toHaveBeenCalledWith({ access_token: 'token-a' })
    expect(serialized).toContain('ITEM_LOGIN_REQUIRED')
    expect(serialized).not.toMatch(/balances|987\.65|1000\.25|token/i)
  })

  it('loads only the connections of the given user', async () => {
    findUnique.mockResolvedValue({ accounts: [] })

    await getAccountsData('user-1')

    expect(findUnique).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: { id: 'user-1' } }))
  })
})
