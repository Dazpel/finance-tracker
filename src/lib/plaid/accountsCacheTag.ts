// Tag on getAccountsData's cached result. Every write that adds, removes or repairs
// a PlaidAccount must revalidate it, or /accounts and the mobile list stay stale.
export const accountsCacheTag = (userId: string) => `user-accounts-${userId}`;
