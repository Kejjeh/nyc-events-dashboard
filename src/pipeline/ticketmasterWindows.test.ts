import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchTicketmasterWindows, paced, type TmPageFn } from './ticketmasterWindows';
import { fetchTicketmaster } from './sources';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.parse('2026-12-25T00:00:00Z');

interface FakeEvent {
  id: string;
  at: number;
}

/** `perDay` events a day, spread evenly, for `days` days from START. */
function catalogue(perDay: number, days: number): FakeEvent[] {
  return Array.from({ length: perDay * days }, (_, i) => ({ id: `e${i}`, at: START + (i * DAY) / perDay }));
}

/** Answers like Discovery: date-ascending, filtered, and refusing anything past result 1,000. */
function fakeApi(events: FakeEvent[]) {
  const fetchPage = vi.fn<TmPageFn>(async (startDateTime, endDateTime, page) => {
    if ((page + 1) * 200 > 1000) throw new Error('deep paging limit');
    const from = Date.parse(startDateTime);
    const to = Date.parse(endDateTime);
    const hits = events.filter((e) => e.at >= from && e.at <= to).sort((a, b) => a.at - b.at);
    return {
      _embedded: { events: hits.slice(page * 200, (page + 1) * 200) },
      page: { totalElements: hits.length, totalPages: Math.ceil(hits.length / 200) },
    };
  });
  return fetchPage;
}

describe('fetchTicketmasterWindows', () => {
  it('returns every event across the range when far more than 1,000 exist', async () => {
    const events = catalogue(250, 120); // 30,000: the old query stopped on day 4
    const fetchPage = fakeApi(events);
    const got = await fetchTicketmasterWindows({ startMs: START, endMs: START + 120 * DAY, maxCalls: 1200, fetchPage });
    expect(new Set(got.map((e) => e.id))).toEqual(new Set(events.map((e) => e.id)));
    expect(got).toHaveLength(events.length);
    expect(fetchPage.mock.calls.length).toBeLessThan(400);
  });

  it('does not split a range one query can reach', async () => {
    const fetchPage = fakeApi(catalogue(90, 10)); // 900
    const got = await fetchTicketmasterWindows({ startMs: START, endMs: START + 10 * DAY, maxCalls: 50, fetchPage });
    expect(got).toHaveLength(900);
    expect(fetchPage).toHaveBeenCalledTimes(5);
  });

  it('still reads everything if the reported total stops counting at 1,000', async () => {
    const events = catalogue(250, 30);
    const inner = fakeApi(events);
    const fetchPage: TmPageFn = async (...args) => {
      const body = await inner(...args);
      return { ...body, page: { totalElements: Math.min(body.page!.totalElements!, 1000) } };
    };
    const got = await fetchTicketmasterWindows({ startMs: START, endMs: START + 30 * DAY, maxCalls: 1200, fetchPage });
    expect(got).toHaveLength(events.length);
  });

  it('rejects when a page comes back empty although the total says it has events', async () => {
    const inner = fakeApi(catalogue(90, 10));
    const fetchPage: TmPageFn = async (from, to, page) => {
      const body = await inner(from, to, page);
      return page === 2 ? { page: body.page } : body;
    };
    await expect(
      fetchTicketmasterWindows({ startMs: START, endMs: START + 10 * DAY, maxCalls: 50, fetchPage }),
    ).rejects.toThrow('page 2 is empty');
  });

  it('stops at the call limit, keeping the nearest dates and saying where coverage ends', async () => {
    const warn = vi.fn();
    const events = catalogue(250, 120);
    const fetchPage = fakeApi(events);
    const got = await fetchTicketmasterWindows({ startMs: START, endMs: START + 120 * DAY, maxCalls: 40, fetchPage, warn });
    expect(fetchPage).toHaveBeenCalledTimes(40);
    expect(warn).toHaveBeenCalledTimes(1);
    const incompleteFrom = Date.parse(warn.mock.calls[0][0].match(/from (\S+) on/)![1]);
    expect(incompleteFrom).toBeGreaterThan(START);
    const complete = got.filter((e) => e.at < incompleteFrom);
    expect(complete).toHaveLength(events.filter((e) => e.at < incompleteFrom).length);
  });

  it('gives up splitting when over 1,000 events share an instant, and warns', async () => {
    const warn = vi.fn();
    const events = Array.from({ length: 1500 }, (_, i) => ({ id: `e${i}`, at: START + DAY }));
    const got = await fetchTicketmasterWindows({
      startMs: START, endMs: START + 30 * DAY, maxCalls: 1200, fetchPage: fakeApi(events), warn,
    });
    expect(got).toHaveLength(1000);
    expect(warn.mock.calls[0][0]).toContain('only the first 1000 are reachable');
  });

  it('rejects rather than returning a partial set when a page fails or has no total', async () => {
    const range = { startMs: START, endMs: START + DAY, maxCalls: 50 };
    await expect(
      fetchTicketmasterWindows({ ...range, fetchPage: async () => Promise.reject(new Error('HTTP 500')) }),
    ).rejects.toThrow('HTTP 500');
    await expect(
      fetchTicketmasterWindows({ ...range, fetchPage: async () => ({}) }),
    ).rejects.toThrow('totalElements');
  });
});

describe('paced', () => {
  it('spaces call starts by the gap and does not wait after a slow call', async () => {
    let clock = 0;
    const starts: number[] = [];
    const durations = [50, 500, 0];
    const call = paced(
      async () => {
        starts.push(clock);
        clock += durations[starts.length - 1];
      },
      250,
      () => clock,
      async (ms) => {
        clock += ms;
      },
    );
    await call();
    await call();
    await call();
    expect(starts).toEqual([0, 250, 750]);
  });
});

describe('fetchTicketmaster', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reads New York past 1,000 events, up to the live window, and other states with one query', async () => {
    vi.useFakeTimers();
    const ny = fakeApi(catalogue(60, 200)); // 12,000 over 200 days
    const requests: URLSearchParams[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const q = new URL(url).searchParams;
      requests.push(q);
      const body =
        q.get('stateCode') === 'NY'
          ? await ny(q.get('startDateTime')!, q.get('endDateTime')!, Number(q.get('page')))
          : { _embedded: { events: [{ id: `${q.get('stateCode')}-1` }] }, page: { totalElements: 1, totalPages: 1 } };
      return new Response(JSON.stringify(body));
    });

    const pending = fetchTicketmaster('test-key', '2026-12-25T00:00:00.000Z');
    await vi.runAllTimersAsync();
    const { records } = await pending;

    const nyDays = records.filter((r) => r.at != null).map((r) => (r.at - START) / DAY);
    expect(nyDays.length).toBeGreaterThanOrEqual(120 * 60);
    expect(Math.max(...nyDays)).toBeGreaterThan(119);
    expect(Math.max(...nyDays)).toBeLessThanOrEqual(122);
    expect(requests.filter((q) => q.get('stateCode') === 'NJ')).toHaveLength(1);
    expect(records.some((r) => r.id === 'ME-1')).toBe(true);
  });
});
