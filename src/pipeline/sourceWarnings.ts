import type { SourceStatus } from '../domain/event';
import { nycDateOf } from '../ingestion/datetime';
import type { SourceOutcome } from './sourceOutcome';

const escapeData = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s: string) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * One GitHub Actions warning per source whose fetch failed this run. Failing
 * sources never sink a refresh, so without these the run is plain green and the
 * only trace is a line deep in the log. A skipped source or one with no key is
 * expected, not failing, and stays quiet.
 */
export function sourceWarnings(
  outcomes: SourceOutcome[],
  previous: SourceStatus[] | undefined,
): string[] {
  const lastFetch = new Map((previous ?? []).map((row) => [row.source, row.asOf]));
  return outcomes
    .filter((o) => o.health === 'error')
    .map((o) => {
      const asOf = lastFetch.get(o.source);
      const age = asOf && !Number.isNaN(Date.parse(asOf)) ? `Last refreshed ${nycDateOf(asOf)}` : 'Last refresh unknown';
      const title = escapeProperty(`Event source failing: ${o.source}`);
      return `::warning title=${title}::${escapeData(`${o.detail ?? 'fetch failed'}. ${age}.`)}`;
    });
}
