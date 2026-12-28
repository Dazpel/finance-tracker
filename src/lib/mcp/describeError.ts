const SHORT_CODE = /^\w{1,32}$/;

/** Only the type and code of an error. Its message and stack can hold query details or the user's data. */
export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { errorName: typeof error };
  const { code } = error as { code?: unknown };
  return {
    errorName: error.constructor.name,
    errorCode: typeof code === 'string' && SHORT_CODE.test(code) ? code : undefined,
  };
}
