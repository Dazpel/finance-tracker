// Plaid SDK errors are axios errors: `config.headers` carries PLAID-SECRET and
// `config.data` carries the access_token. Dumping the whole object into a log
// (Vercel keeps them) or a response leaks both. Keep only the response payload.
type AxiosLikeError = {
  isAxiosError?: boolean;
  config?: unknown;
  message?: string;
  response?: { status?: number; data?: unknown };
};

export const toLoggableError = (error: unknown): unknown => {
  if (typeof error !== 'object' || error === null) return error;

  const axiosLike = error as AxiosLikeError;
  if (!axiosLike.isAxiosError && !('config' in axiosLike)) return error;

  return {
    message: axiosLike.message,
    status: axiosLike.response?.status,
    data: axiosLike.response?.data,
  };
};
