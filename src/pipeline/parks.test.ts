import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchParks } from './sources';

afterEach(() => vi.unstubAllGlobals());

/** Answers every request with `rows` and records the URLs asked for. */
function stubRows(rows: unknown) {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(rows), { status: 200 });
    }),
  );
  return urls;
}

describe('fetchParks', () => {
  it("reads the city's Open Data copy, never the Parks site", async () => {
    // nycgovparks.org challenges most GitHub runners (HTTP 405) and its
    // robots.txt closes /xml/. The same rows are published for reuse here.
    const urls = stubRows([{ guid: '1' }]);

    const batch = await fetchParks();

    expect(batch).toEqual({ source: 'nyc-parks', records: [{ guid: '1' }] });
    expect(urls).toHaveLength(1);
    expect(new URL(urls[0]).host).toBe('data.cityofnewyork.us');
    expect(new URL(urls[0]).pathname).toBe('/resource/w3wp-dpdi.json');
  });

  it('asks for more than the 1,000 rows the API returns by default', async () => {
    const urls = stubRows([{ guid: '1' }]);

    await fetchParks();

    expect(Number(new URL(urls[0]).searchParams.get('$limit'))).toBeGreaterThanOrEqual(5000);
  });

  it('fails on an empty dataset, so the last good events are kept', async () => {
    stubRows([]);

    await expect(fetchParks()).rejects.toThrow('NYC Parks: the dataset is empty');
  });
});
