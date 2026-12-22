import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from './fetchJson';

const respondWith = (response: Response) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

afterEach(() => vi.unstubAllGlobals());

describe('fetchJson', () => {
  it('returns the parsed body', async () => {
    respondWith(Response.json({ success: true, items: [1] }));
    await expect(fetchJson('/x')).resolves.toEqual({ success: true, items: [1] });
  });

  it('throws on an error status without leaking the server message', async () => {
    respondWith(Response.json({ error: 'secret detail' }, { status: 500 }));
    await expect(fetchJson('/x')).rejects.toThrow('Request failed (500)');
  });

  it('throws on an HTML body', async () => {
    respondWith(new Response('<html></html>'));
    await expect(fetchJson('/x')).rejects.toThrow('invalid response');
  });

  it('throws on success: false', async () => {
    respondWith(Response.json({ success: false, error: 'secret detail' }));
    await expect(fetchJson('/x')).rejects.toThrow(/^Request failed$/);
  });
});
