export const MCP_READ_SCOPE = 'mcp:read';

export const MAX_RANGE_YEARS = 2;
export const MAX_TEXT_LENGTH = 200;
export const MAX_SEARCH_LENGTH = 100;
export const MAX_CURSOR_LENGTH = 512;
export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 200;
export const DEFAULT_TOP_N = 10;
export const MAX_TOP_N = 50;

export const UNKNOWN_MERCHANT = 'Unknown';

export const LOAD_ERROR_MESSAGE = 'Could not load your data. Please try again.';
export const CURSOR_ERROR_MESSAGE = 'Invalid or expired cursor. Start again without a cursor.';

/** Why a tool call failed, as written to the log. */
export const TOOL_ERROR_REASONS = { invalidCursor: 'invalid_cursor', error: 'error' } as const;

export const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, openWorldHint: false };
