// /connect carries a sign-in secret (external_auth_id) in its query string, so it must
// not reach Vercel. Other pages are reported as they are.
export const redactUrl = (url: string) => {
  // The base only makes relative URLs parseable; it never reaches the result.
  const { pathname } = new URL(url, 'https://base.invalid');
  const isConnectPage = pathname === '/connect' || pathname === '/connect/';

  return isConnectPage ? url.split(/[?#]/)[0] : url;
};
