import type { Category, Event } from '../domain/event';
import { nycLocationFromLatLng } from './nycLocation';

/**
 * Parks category labels grouped into our taxonomy. An item carries several
 * labels, so mapping scans these groups in priority order (music > food >
 * sports) and returns the first taxonomy bucket that matches.
 */
const PARKS_CATEGORY_GROUPS: ReadonlyArray<readonly [Category, ReadonlySet<string>]> = [
  ['music', new Set(['Concerts', 'Free Summer Concerts'])],
  ['food', new Set(['Food', 'Markets'])],
  [
    'kids',
    new Set([
      "Children's Events",
      'Kids',
      'Family',
      'Youth Programs',
      'After School',
      'Junior',
      'Teen Programs',
      'Sports Camps',
      'Summer Sports Experience',
    ]),
  ],
  [
    'sports',
    new Set([
      'Sports',
      'Fitness',
      'Exercise Classes',
      'Shape Up NYC',
      'Outdoor Fitness',
      'Yoga & Pilates Classes',
      'Running/Jogging',
      'Basketball/Netball',
      'Football',
      'Soccer',
      'Pickleball',
      'Volleyball',
      'Handball',
      'Baseball/Softball',
      'Track & Field',
      'Swimming/Aquatics',
      'Martial Arts',
      'Strength Training/Weightlifting',
      'Social Sports',
    ]),
  ],
];

/** Maps a Parks pipe-delimited category string to our taxonomy. */
function categoryForParks(categories: string): Category {
  const list = categories.split('|').map((c) => c.trim());
  for (const [category, labels] of PARKS_CATEGORY_GROUPS) {
    if (list.some((c) => labels.has(c))) {
      return category;
    }
  }
  return 'other';
}

/** Socrata's "2026-08-23T15:00:00.000" (New York wall-clock) as our bare local ISO. */
function localIso(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value.slice(0, 19) : undefined;
}

/**
 * Normalizes one row of the city's "NYC Parks Public Events – Upcoming 14 Days"
 * dataset. The borough comes from the row's "lat, lon" string by
 * point-in-polygon against the four target boroughs; points outside them
 * (Staten Island, New Jersey, bad data) return null. The dataset leaves out
 * empty columns, so everything but the id, title, start and place is optional.
 */
export function normalizeParksEvent(raw: any): Event | null {
  const start = localIso(raw.starttime);
  if (!raw.guid || !raw.title || !start) return null;

  const [lat, lon] = (raw.coordinates ?? '').split(',').map((n: string) => parseFloat(n.trim()));
  const loc = nycLocationFromLatLng(lat, lon);
  if (!loc) return null;

  const end = localIso(raw.endtime);
  return {
    id: `nyc-parks:${raw.guid}`,
    title: raw.title,
    category: categoryForParks(raw.categories ?? ''),
    ...loc,
    venue: raw.location ?? raw.parknames ?? 'NYC Parks',
    start,
    ...(end && { end }),
    isFree: true,
    url: raw.link?.url ?? '',
    source: 'nyc-parks',
    lat,
    lon,
  };
}
