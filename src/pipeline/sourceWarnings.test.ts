import { describe, expect, it } from 'vitest';
import type { SourceStatus } from '../domain/event';
import type { SourceOutcome } from './sourceOutcome';
import { sourceWarnings } from './sourceWarnings';

const failed = (source: SourceOutcome['source'], detail: string): SourceOutcome => ({
  source,
  health: 'error',
  batch: null,
  detail,
});

describe('sourceWarnings', () => {
  it('names a failing source, why it failed and when it last worked', () => {
    const previous: SourceStatus[] = [
      { source: 'smallslive', count: 421, fresh: false, status: 'error', asOf: '2026-12-16T04:53:33.311Z' },
    ];

    expect(
      sourceWarnings([failed('smallslive', 'calendar template parsed to zero records')], previous),
    ).toEqual([
      '::warning title=Event source failing%3A smallslive::calendar template parsed to zero records. Last refreshed 2026-12-15.',
    ]);
  });

  it('says so when it is not known when the source last worked', () => {
    expect(sourceWarnings([failed('jambase', 'HTTP 401')], undefined)).toEqual([
      '::warning title=Event source failing%3A jambase::HTTP 401. Last refresh unknown.',
    ]);
  });

  it('treats an unreadable last date as unknown, so a bad row cannot stop the refresh', () => {
    const previous: SourceStatus[] = [{ source: 'bpl', count: 1, fresh: false, asOf: 'garbage' }];

    expect(sourceWarnings([failed('bpl', 'HTTP 403')], previous)).toEqual([
      '::warning title=Event source failing%3A bpl::HTTP 403. Last refresh unknown.',
    ]);
  });

  it('stays quiet for sources that fetched, were skipped, or have no key', () => {
    const outcomes: SourceOutcome[] = [
      { source: 'dice', health: 'ok', batch: { source: 'dice', records: [] } },
      { source: 'ticketmaster', health: 'skipped', batch: null, detail: 'push run' },
      { source: 'songkick', health: 'missing-key', batch: null, detail: 'no key' },
    ];

    expect(sourceWarnings(outcomes, undefined)).toEqual([]);
  });

  it('keeps text from the failure from ending the line or starting a new command', () => {
    const [line] = sourceWarnings([failed('bpl', '50% done\r\n::error::fake')], undefined);

    expect(line).not.toMatch(/[\r\n]/);
    expect(line).toContain('50%25 done%0D%0A::error::fake');
  });
});
