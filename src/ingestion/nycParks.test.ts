import { describe, it, expect } from 'vitest';
import { normalizeParksEvent } from './nycParks';

describe('normalizeParksEvent', () => {
  it('normalizes a Parks concert row into a free music Event', () => {
    // Shape of one row of the NYC Open Data dataset w3wp-dpdi (unused columns left out).
    const raw = {
      guid: '2200001',
      title: 'Charlie Parker Jazz Festival',
      link: { url: 'http://www.nycgovparks.org/events/2026/08/23/charlie-parker-jazz-festival' },
      starttime: '2026-08-23T15:00:00.000',
      endtime: '2026-08-23T19:00:00.000',
      location: 'Marcus Garvey Park',
      categories: 'Best for Kids | Concerts | Free Summer Concerts',
      coordinates: '40.80230, -73.94209', // Harlem, Manhattan
    };

    const event = normalizeParksEvent(raw);

    expect(event).toEqual({
      id: 'nyc-parks:2200001',
      title: 'Charlie Parker Jazz Festival',
      category: 'music',
      borough: 'Manhattan',
      neighborhood: 'East Harlem (North)',
      venue: 'Marcus Garvey Park',
      start: '2026-08-23T15:00:00',
      end: '2026-08-23T19:00:00',
      isFree: true,
      url: 'http://www.nycgovparks.org/events/2026/08/23/charlie-parker-jazz-festival',
      source: 'nyc-parks',
      lat: 40.8023,
      lon: -73.94209,
    });
  });

  function eventWithCategories(categories: string) {
    return normalizeParksEvent({
      guid: '1',
      title: 'x',
      link: { url: 'x' },
      starttime: '2026-08-23T13:00:00.000',
      endtime: '2026-08-23T14:00:00.000',
      location: 'x',
      categories,
      coordinates: '40.80230, -73.94209',
    });
  }

  it.each([
    ['Markets | Best for Kids', 'food'],
    ['Food | Festivals', 'food'],
    ['Basketball/Netball | Sports', 'sports'],
    ['Fitness | Exercise Classes', 'sports'],
    ['Best for Kids | Arts & Crafts', 'other'],
    ['Sports | Concerts', 'music'], // music outranks sports
    ['Markets | Free Summer Concerts', 'music'], // music outranks food
    ['Sports | Food', 'food'], // food outranks sports
  ])('maps categories "%s" to %s', (categories, expected) => {
    expect(eventWithCategories(categories)!.category).toBe(expected);
  });

  function eventAt(coordinates: string) {
    return normalizeParksEvent({
      guid: '1',
      title: 'x',
      link: { url: 'x' },
      starttime: '2026-08-23T13:00:00.000',
      endtime: '2026-08-23T14:00:00.000',
      location: 'x',
      categories: 'Nature',
      coordinates,
    });
  }

  it.each([
    ['40.67820, -73.97720', 'Brooklyn'],
    ['40.74980, -73.79760', 'Queens'],
    ['40.82960, -73.92620', 'Bronx'],
  ])('places coordinates %s in %s', (coordinates, expected) => {
    expect(eventAt(coordinates)!.borough).toBe(expected);
  });

  it.each([
    ['Staten Island', '40.57950, -74.15020'],
    ['outside NYC (Newark)', '40.73570, -74.17240'],
  ])('drops events outside the four boroughs (%s)', (_label, coordinates) => {
    expect(eventAt(coordinates)).toBeNull();
  });

  it('leaves the end off, rather than dropping the event, when the row has none', () => {
    const event = normalizeParksEvent({
      guid: '1',
      title: 'x',
      link: { url: 'x' },
      starttime: '2026-08-23T13:00:00.000',
      location: 'x',
      categories: 'Nature',
      coordinates: '40.80230, -73.94209',
    });

    expect(event!.start).toBe('2026-08-23T13:00:00');
    expect(event).not.toHaveProperty('end');
  });

  it.each(['title', 'guid', 'starttime'])('drops a row with no %s', (field) => {
    const raw: Record<string, unknown> = {
      guid: '1',
      title: 'x',
      link: { url: 'x' },
      starttime: '2026-08-23T13:00:00.000',
      location: 'x',
      categories: 'Nature',
      coordinates: '40.80230, -73.94209',
    };
    delete raw[field];

    expect(normalizeParksEvent(raw)).toBeNull();
  });
});
