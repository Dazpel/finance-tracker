// The only Plaid account fields the app uses. Keep balances and other Plaid data out:
// this shape is stored in the shared remote cache and sent to the browser.
export type LinkedAccount = {
  account_id: string;
  name: string;
  type: string;
  mask: string | null;
};

export type AccountType = {
  institutionName: string;
  accounts: LinkedAccount[];
};

export interface ConnectionType {
  institutionName: string;
  plaidAccountId: string;
}

export type AccountWithErrors = {
  error: string;
} & ConnectionType;

export type AccountsPageProps = {
  accounts: AccountType[];
  connections: ConnectionType[];
  accountsWithErrors: AccountWithErrors[];
};
