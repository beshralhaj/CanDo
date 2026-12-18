/**
 * Wall-clock → UTC conversion for iCalendar TZID values using the platform's Intl data
 * (Hermes ships ICU time zones on Android and iOS). No time-zone database dependency.
 */

/** Outlook/Exchange feeds often use Windows zone names. The most common ones, mapped to IANA. */
const WINDOWS_ZONES: Record<string, string> = {
  'Pacific Standard Time': 'America/Los_Angeles',
  'Mountain Standard Time': 'America/Denver',
  'US Mountain Standard Time': 'America/Phoenix',
  'Central Standard Time': 'America/Chicago',
  'Eastern Standard Time': 'America/New_York',
  'Atlantic Standard Time': 'America/Halifax',
  'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu',
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'FLE Standard Time': 'Europe/Kiev',
  'GTB Standard Time': 'Europe/Bucharest',
  'Russian Standard Time': 'Europe/Moscow',
  'Turkey Standard Time': 'Europe/Istanbul',
  'Egypt Standard Time': 'Africa/Cairo',
  'South Africa Standard Time': 'Africa/Johannesburg',
  'E. Africa Standard Time': 'Africa/Nairobi',
  'Arabian Standard Time': 'Asia/Dubai',
  'Arab Standard Time': 'Asia/Riyadh',
  'India Standard Time': 'Asia/Kolkata',
  'China Standard Time': 'Asia/Shanghai',
  'Singapore Standard Time': 'Asia/Singapore',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Korea Standard Time': 'Asia/Seoul',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'New Zealand Standard Time': 'Pacific/Auckland',
  'SA Pacific Standard Time': 'America/Bogota',
  'E. South America Standard Time': 'America/Sao_Paulo',
  UTC: 'UTC',
};

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(tz: string): Intl.DateTimeFormat | null {
  if (formatters.has(tz)) return formatters.get(tz) ?? null;
  let f: Intl.DateTimeFormat | null = null;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    // Validate eagerly: some engines only throw on first format.
    f.formatToParts(new Date(0));
  } catch {
    f = null;
  }
  formatters.set(tz, f);
  return f;
}

/** Normalises a TZID (strips quotes and "/mozilla.org/…" prefixes, maps Windows names). Null if unknown. */
export function normaliseTimeZone(tzid: string): string | null {
  const cleaned = tzid.replace(/^"|"$/g, '').replace(/^\/[^/]+\/[^/]+\//, '').trim();
  const candidate = WINDOWS_ZONES[cleaned] ?? cleaned;
  return formatterFor(candidate) ? candidate : null;
}

/** Offset (ms) of `tz` from UTC at the given instant. */
function offsetAt(utcMs: number, tz: string): number {
  const f = formatterFor(tz);
  if (!f) return 0;
  const parts: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(utcMs))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour === 24 ? 0 : parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

export interface WallTime {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * Converts a wall-clock time to an epoch.
 * zone: IANA id, 'UTC', or null for "floating" (device local time).
 */
export function wallTimeToEpoch(w: WallTime, zone: string | null): number {
  if (zone === null) return new Date(w.year, w.month - 1, w.day, w.hour, w.minute, w.second).getTime();
  const naive = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  if (zone === 'UTC') return naive;
  const guess = naive - offsetAt(naive, zone);
  return naive - offsetAt(guess, zone);
}
