import { describe, it, expect } from 'vitest';
import type { Event } from '../domain/event';
import { googleCalendarUrl, toIcs } from './calendar';

const base: Event = {
  id: 'dice:123',
  title: 'Jazz Quartet, Live',
  category: 'music',
  borough: 'Brooklyn',
  neighborhood: 'Williamsburg',
  venue: 'Some Club; Backroom',
  start: '2026-06-15T20:00:00',
  isFree: true,
  url: 'https://example.com/e/123',
  source: 'dice',
};

describe('googleCalendarUrl', () => {
  it('defaults the end to two hours after start and tags the NYC timezone', () => {
    const url = new URL(googleCalendarUrl(base));
    expect(url.hostname).toBe('calendar.google.com');
    expect(url.searchParams.get('text')).toBe('Jazz Quartet, Live');
    expect(url.searchParams.get('dates')).toBe('20260615T200000/20260615T220000');
    expect(url.searchParams.get('ctz')).toBe('America/New_York');
    expect(url.searchParams.get('location')).toBe('Some Club; Backroom, Williamsburg, Brooklyn, NY');
  });

  it('uses an explicit end time when present', () => {
    const url = new URL(googleCalendarUrl({ ...base, end: '2026-06-15T23:30:00' }));
    expect(url.searchParams.get('dates')).toBe('20260615T200000/20260615T233000');
  });

  it('treats a date-only event as all-day spanning to the next day', () => {
    const url = new URL(googleCalendarUrl({ ...base, start: '2026-06-15', end: undefined }));
    expect(url.searchParams.get('dates')).toBe('20260615/20260616');
    expect(url.searchParams.get('ctz')).toBeNull();
  });
});

describe('toIcs', () => {
  const ics = toIcs(base, '2026-06-10T12:00:00.000Z');

  it('produces a valid single-event calendar', () => {
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('UID:dice:123@nyc-events');
    expect(ics).toContain('DTSTAMP:20260610T120000Z');
    expect(ics).toContain('DTSTART;TZID=America/New_York:20260615T200000');
    expect(ics).toContain('DTEND;TZID=America/New_York:20260615T220000');
    expect(ics).toContain('URL:https://example.com/e/123');
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
  });

  it('escapes commas and semicolons in text fields', () => {
    expect(ics).toContain('SUMMARY:Jazz Quartet\\, Live');
    expect(ics).toContain('Some Club\\; Backroom');
  });

  it('emits an all-day VEVENT for a date-only event', () => {
    const allDay = toIcs({ ...base, start: '2026-06-15', end: undefined }, '2026-06-10T12:00:00Z');
    expect(allDay).toContain('DTSTART;VALUE=DATE:20260615');
    expect(allDay).toContain('DTEND;VALUE=DATE:20260616');
  });

  it('keeps a timed start timed when the end is date-only (no invalid VALUE=DATE)', () => {
    const mixed = toIcs({ ...base, end: '2026-06-16' }, '2026-06-10T12:00:00Z');
    expect(mixed).toContain('DTSTART;TZID=America/New_York:20260615T200000');
    // The date-only end is coerced to a timestamp (start + 2h), never VALUE=DATE.
    expect(mixed).toContain('DTEND;TZID=America/New_York:20260615T220000');
    expect(mixed).not.toContain('VALUE=DATE');
  });

  it('folds content lines to 75 octets per RFC 5545', () => {
    const longTitle = 'A Very Long Event Title That Comfortably Exceeds Seventy Five Octets ' + 'x'.repeat(40);
    const ics = toIcs({ ...base, title: longTitle }, '2026-06-10T12:00:00Z');
    const enc = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(enc.encode(line).length).toBeLessThanOrEqual(75);
    }
    // Continuation lines begin with a single space.
    expect(ics).toMatch(/\r\n /);
  });
});

/** The ICS content lines with RFC 5545 folding undone. */
function icsLines(event: Event): string[] {
  return toIcs(event, '2026-06-10T12:00:00Z').replace(/\r\n /g, '').split('\r\n');
}

describe('real source shapes that used to export broken entries', () => {
  // NYC Open Data (Socrata) timestamps carry milliseconds.
  const socrata: Event = {
    ...base,
    source: 'nyc-open-data',
    start: '2026-12-27T08:00:00.000',
    end: '2026-12-27T10:00:00.000',
  };

  it('drops fractional seconds, which neither calendar format allows', () => {
    const url = new URL(googleCalendarUrl(socrata));
    expect(url.searchParams.get('dates')).toBe('20261227T080000/20261227T100000');
    expect(icsLines(socrata)).toContain('DTSTART;TZID=America/New_York:20261227T080000');
    expect(icsLines(socrata)).toContain('DTEND;TZID=America/New_York:20261227T100000');
  });

  it('drops fractional seconds from the default end too', () => {
    const url = new URL(googleCalendarUrl({ ...socrata, end: undefined }));
    expect(url.searchParams.get('dates')).toBe('20261227T080000/20261227T100000');
  });

  it('falls back to the default duration when the end is not after the start', () => {
    // NYC Parks published a New Year's Eve party as 10 PM – 12:30 AM on one date.
    const party = { ...base, start: '2026-12-31T22:00:00', end: '2026-12-31T00:30:00' };
    const url = new URL(googleCalendarUrl(party));
    expect(url.searchParams.get('dates')).toBe('20261231T220000/20270101T000000');
    expect(icsLines(party)).toContain('DTEND;TZID=America/New_York:20270101T000000');

    const zeroLength = new URL(googleCalendarUrl({ ...base, end: base.start }));
    expect(zeroLength.searchParams.get('dates')).toBe('20260615T200000/20260615T220000');
  });

  it('makes an all-day event last at least one day (DTEND is exclusive)', () => {
    const url = new URL(googleCalendarUrl({ ...base, start: '2026-06-15', end: '2026-06-15' }));
    expect(url.searchParams.get('dates')).toBe('20260615/20260616');
  });

  it('calls only free events free', () => {
    const paid = { ...base, isFree: false };
    expect(new URL(googleCalendarUrl(paid)).searchParams.get('details')).toBe(
      'https://example.com/e/123\n\nVia NYC Events.',
    );
    expect(icsLines(paid).join('\n')).not.toContain('Free event');
    expect(new URL(googleCalendarUrl(base)).searchParams.get('details')).toBe(
      'https://example.com/e/123\n\nFree event via NYC Events.',
    );
  });

  it.each([['empty', ''], ['script', 'javascript:alert(1)']])(
    'leaves out an unusable link (%s)',
    (_label, url) => {
      const event = { ...base, url };
      expect(new URL(googleCalendarUrl(event)).searchParams.get('details')).toBe('Free event via NYC Events.');
      const lines = icsLines(event);
      expect(lines.some((l) => l.startsWith('URL:'))).toBe(false);
      expect(lines).toContain('DESCRIPTION:Free event via NYC Events.');
    },
  );
});
