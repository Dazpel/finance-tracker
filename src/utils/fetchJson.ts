// fetch + JSON for client code that must tell "failed" apart from "empty".
// Throws on network errors, non-2xx statuses, non-JSON bodies (e.g. a sign-in
// page after a redirect) and `{ success: false }` payloads. The message is
// generic on purpose: server error text is never surfaced to the UI.
export async function fetchJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);

  const body = await response.json().catch(() => {
    throw new Error('Request failed (invalid response)');
  });
  if (body?.success === false) throw new Error('Request failed');

  return body as T;
}
