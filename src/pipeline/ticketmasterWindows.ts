/**
 * Ticketmaster's Discovery API only lets a query reach its first 1,000 results,
 * and results come back date-ascending. A state with more upcoming events than
 * that is silently cut off at whatever date the 1,000th falls on — New York hits
 * it within days. This module reads a date range completely by halving any window
 * that holds more than one query can return.
 */

/** Results per page (the size the fetcher has always asked for). */
export const TM_PAGE_SIZE = 200;
/** 5 pages of 200 = the 1,000 results a single query can reach. */
export const TM_MAX_PAGES = 5;
const REACHABLE = TM_PAGE_SIZE * TM_MAX_PAGES;

/** A window this short is not split further; its first 1,000 results are kept. */
const MIN_WINDOW_MS = 60 * 60 * 1000;

/** The parts of a Discovery API response the walk reads. */
export interface TmResponse {
  _embedded?: { events?: any[] };
  page?: { totalElements?: number; totalPages?: number };
}

/** Fetches one page of one `[startDateTime, endDateTime]` window. */
export type TmPageFn = (startDateTime: string, endDateTime: string, page: number) => Promise<TmResponse>;

export interface TmWindowOptions {
  startMs: number;
  endMs: number;
  /** Hard stop on API calls, so no result set can drain the daily quota. Retries are not counted. */
  maxCalls: number;
  fetchPage: TmPageFn;
  warn?: (message: string) => void;
}

/** Ticketmaster wants whole seconds and a literal Z ("2026-12-25T00:00:00Z"). */
const tmDate = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;

/**
 * Every event Ticketmaster lists between two instants, deduplicated by id.
 *
 * Windows are read earliest first, so if `maxCalls` runs out it is the far future
 * that goes missing, and the warning names the date coverage stops at. A failed
 * page rejects the whole walk: a partial result must not pass as authoritative.
 */
export async function fetchTicketmasterWindows(opts: TmWindowOptions): Promise<any[]> {
  const { startMs, endMs, maxCalls, fetchPage, warn = console.warn } = opts;
  const byId = new Map<string, any>();
  let calls = 0;

  const load = async (start: number, end: number, page: number): Promise<number> => {
    calls++;
    const body = await fetchPage(tmDate(start), tmDate(end), page);
    const total = body?.page?.totalElements;
    // Without a total there is no telling a complete window from a truncated one.
    if (typeof total !== 'number') throw new Error('Ticketmaster: response has no page.totalElements');
    const events = body._embedded?.events ?? [];
    if (events.length === 0 && page * TM_PAGE_SIZE < total) {
      throw new Error(`Ticketmaster: page ${page} is empty but the query reports ${total} events`);
    }
    for (const e of events) if (e?.id) byId.set(e.id, e);
    return total;
  };

  // A stack with the earliest window on top.
  const pending: [number, number][] = [[startMs, endMs]];
  while (pending.length > 0) {
    const [start, end] = pending.pop()!;
    const outOfCalls = () => {
      if (calls < maxCalls) return false;
      warn(`  ticketmaster: stopped at the ${maxCalls}-call limit; events from ${tmDate(start)} on are incomplete`);
      return true;
    };

    if (outOfCalls()) break;
    const total = await load(start, end, 0);

    // Exactly 1,000 is split too: it may be a total that stops counting at the reach.
    if (total >= REACHABLE && end - start > MIN_WINDOW_MS) {
      const mid = Math.floor((start + end) / 2000) * 1000;
      // Overlap by a second so an event exactly on the boundary is in at least one half.
      pending.push([mid - 1000, end], [start, mid]);
      continue;
    }
    if (total >= REACHABLE) {
      warn(`  ticketmaster: ${total} events between ${tmDate(start)} and ${tmDate(end)}; only the first ${REACHABLE} are reachable`);
    }

    const pages = Math.min(Math.ceil(total / TM_PAGE_SIZE), TM_MAX_PAGES);
    for (let page = 1; page < pages; page++) {
      if (outOfCalls()) return [...byId.values()];
      await load(start, end, page);
    }
  }
  return [...byId.values()];
}

/**
 * Wraps an async function so consecutive calls start at least `gapMs` apart.
 * For sequential callers; time the call itself took counts toward the gap.
 */
export function paced<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  gapMs: number,
  now: () => number = Date.now,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): (...args: A) => Promise<R> {
  let nextAt = 0;
  return async (...args) => {
    const wait = nextAt - now();
    if (wait > 0) await sleep(wait);
    nextAt = now() + gapMs;
    return fn(...args);
  };
}
