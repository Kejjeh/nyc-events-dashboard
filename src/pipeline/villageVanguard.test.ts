import { afterEach, expect, it, vi } from 'vitest';
import { fetchVillageVanguard } from './sources';

afterEach(() => vi.unstubAllGlobals());

it('fails when the club home page is down, instead of reporting an empty calendar', async () => {
  // An empty batch counts as a good fetch and would delete the club's stored shows.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));

  await expect(fetchVillageVanguard()).rejects.toThrow('Village Vanguard fetch failed: HTTP 404');
});
