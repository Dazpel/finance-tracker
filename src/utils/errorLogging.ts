// Plaid SDK errors are axios errors: `config.headers` carries PLAID-SECRET and
// `config.data` carries the access_token. Dumping the whole object into a log
// (Vercel keeps them) or a response leaks both. Keep only the response payload.
type AxiosLikeError = {
  isAxiosError?: boolean;
  config?: unknown;
  message?: string;
  response?: { status?: number; data?: unknown };
};

// The message of a Prisma validation error holds the whole arguments: names, amounts and the
// raw Plaid object. It has no error code, so the name is all that is safe to keep.
const PRISMA_VALIDATION_ERROR = 'PrismaClientValidationError';

export const toLoggableError = (error: unknown): unknown => {
  if (typeof error !== 'object' || error === null) return error;

  const { name } = error as { name?: unknown };
  if (name === PRISMA_VALIDATION_ERROR) return { name };

  const axiosLike = error as AxiosLikeError;
  if (!axiosLike.isAxiosError && !('config' in axiosLike)) return error;

  return {
    message: axiosLike.message,
    status: axiosLike.response?.status,
    data: axiosLike.response?.data,
  };
};
