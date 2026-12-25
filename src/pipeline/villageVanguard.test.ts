import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchVillageVanguard } from './sources';

afterEach(() => vi.unstubAllGlobals());

/** Answers each request from the first route whose key the URL contains. */
function stubSite(routes: Record<string, [status: number, body: string]>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const [status, body] = Object.entries(routes).find(([part]) => url.includes(part))?.[1] ?? [404, ''];
      return new Response(body, { status });
    }),
  );
}

const CHUNK = '/_next/static/chunks/app/artists/%5BartistSlug%5D/page-abc123.js';
const working = {
  '/api/v3/events/': [
    200,
    JSON.stringify({ events: { id: 7, start_at: '2027-01-05T20:00:00-05:00', end_at: null } }),
  ],
  [CHUNK]: [200, 'access_token=vv-0123456789abcdef "some-trio":{artist:{name:"Some Trio"},eventIds:[7]'],
  'vv.squadup.com/artists/': [200, CHUNK],
  'villagevanguard.com': [200, '<a href="https://vv.squadup.com/artists/some-trio">'],
} satisfies Record<string, [number, string]>;

// An empty batch counts as a good fetch and deletes the club's stored shows, so
// every way of getting nothing out of a broken site has to throw instead.
describe('fetchVillageVanguard', () => {
  it('reads the shows when every step works', async () => {
    stubSite(working);

    const { records } = await fetchVillageVanguard();

    expect(records).toMatchObject([{ id: 7, title: 'Some Trio', slug: 'some-trio' }]);
  });

  it('fails when the home page is down', async () => {
    stubSite({});

    await expect(fetchVillageVanguard()).rejects.toThrow('Village Vanguard fetch failed: HTTP 404');
  });

  it('fails when the home page names no artists, as a bot check would', async () => {
    stubSite({ 'villagevanguard.com': [200, 'Checking your browser'] });

    await expect(fetchVillageVanguard()).rejects.toThrow('Village Vanguard: no artists on the home page');
  });

  it('fails when every show request is refused', async () => {
    stubSite({ ...working, '/api/v3/events/': [401, ''] });

    await expect(fetchVillageVanguard()).rejects.toThrow('Village Vanguard: none of 1 shows could be read');
  });
});
