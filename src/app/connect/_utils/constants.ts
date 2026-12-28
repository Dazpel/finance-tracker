export const WORKOS_COMPLETE_URL = 'https://api.workos.com/authkit/oauth2/complete';

export const WORKOS_TIMEOUT_MS = 10_000;

// WorkOS ids are about 35 characters; anything far longer is not one.
export const MAX_EXTERNAL_AUTH_ID_LENGTH = 255;

export const START_FROM_ASSISTANT_MESSAGE = 'Start the connection from your AI assistant.';
export const NOT_AUTHORIZED_MESSAGE = 'You are not authorized, please contact an admin';
export const ACCOUNT_CHANGED_MESSAGE = 'Your account changed. Reload this page and try again.';
export const COMPLETE_FAILED_MESSAGE =
  'Could not complete the connection. Please start again from your assistant.';

export const getConfirmMessage = (email: string) =>
  `Connect an AI assistant to MoneyEye as ${email}. It will be able to read your transactions, reports and budgets. ` +
  'Signing out of MoneyEye does not disconnect it. Only continue if you started this from your AI assistant.';
