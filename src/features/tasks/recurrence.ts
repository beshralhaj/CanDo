import { addDays, addMonths, addWeeks, addYears, startOfWeek } from 'date-fns';

/**
 * Minimal RFC 5545 RRULE support for task recurrence, computed in local time so
 * DST changes never shift a task's time of day.
 *
 * Supported parts: FREQ (DAILY|WEEKLY|MONTHLY|YEARLY), INTERVAL, BYDAY (weekly), UNTIL, COUNT
 * (COUNT counts the remaining occurrences: each spawned instance carries COUNT − 1, see `rruleForNextInstance`).
 */
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type Weekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export interface RecurrenceRule {
  freq: Frequency;
  interval: number;
  byDay: Weekday[];
  until: Date | null;
  count: number | null;
}

/** JS getDay() index → RRULE weekday. */
export const WEEKDAYS: readonly Weekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export const WEEKDAY_SET: readonly Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR'];

const FREQS: readonly Frequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

function isWeekday(value: string): value is Weekday {
  return (WEEKDAYS as readonly string[]).includes(value);
}

function parseUntil(value: string): Date | null {
  // Forms: 20261231 or 20261231T235959Z
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h = '23', mi = '59', s = '59', z] = m;
  const parts = [Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)] as const;
  return z ? new Date(Date.UTC(...parts)) : new Date(...parts);
}

export function parseRRule(rrule: string): RecurrenceRule | null {
  const body = rrule.replace(/^RRULE:/i, '').trim();
  if (!body) return null;
  const parts = new Map<string, string>();
  for (const pair of body.split(';')) {
    const [k, v] = pair.split('=');
    if (k && v) parts.set(k.toUpperCase(), v.toUpperCase());
  }
  const freq = parts.get('FREQ');
  if (!freq || !(FREQS as readonly string[]).includes(freq)) return null;
  const interval = Math.max(1, Number.parseInt(parts.get('INTERVAL') ?? '1', 10) || 1);
  const byDay = (parts.get('BYDAY') ?? '')
    .split(',')
    .map((d) => d.trim().slice(-2))
    .filter(isWeekday);
  const untilRaw = parts.get('UNTIL');
  const countRaw = parts.get('COUNT');
  return {
    freq: freq as Frequency,
    interval,
    byDay,
    until: untilRaw ? parseUntil(untilRaw) : null,
    count: countRaw ? Number.parseInt(countRaw, 10) || null : null,
  };
}

export function buildRRule(rule: Pick<RecurrenceRule, 'freq'> & Partial<RecurrenceRule>): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval && rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.byDay && rule.byDay.length > 0) parts.push(`BYDAY=${rule.byDay.join(',')}`);
  if (rule.count) parts.push(`COUNT=${rule.count}`);
  else if (rule.until) parts.push(`UNTIL=${formatUntil(rule.until)}`);
  return parts.join(';');
}

/** UNTIL as a local date (end of that day), e.g. 20271231. */
function formatUntil(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The rule the next spawned instance carries. COUNT=n means n occurrences in total including
 * the current one, so the next instance gets COUNT=n−1, and COUNT=1 ends the series (null).
 */
export function rruleForNextInstance(rrule: string): string | null {
  const rule = parseRRule(rrule);
  if (!rule) return null;
  if (rule.count === null) return rrule;
  if (rule.count <= 1) return null;
  return buildRRule({ ...rule, count: rule.count - 1 });
}

/** Inverse of `rruleForNextInstance` (used by undo): COUNT=n → COUNT=n+1. */
export function rruleForPreviousInstance(rrule: string): string {
  const rule = parseRRule(rrule);
  if (!rule || rule.count === null) return rrule;
  return buildRRule({ ...rule, count: rule.count + 1 });
}

/** Order of a weekday inside an RRULE week (WKST=MO). */
const weekPosition = (d: Weekday): number => (WEEKDAYS.indexOf(d) + 6) % 7;

/**
 * Next occurrence strictly after `from`, keeping `from`'s local time of day.
 * Returns null when the rule is invalid or past UNTIL.
 */
export function nextOccurrence(rrule: string, from: Date): Date | null {
  const rule = parseRRule(rrule);
  if (!rule) return null;
  let next: Date;
  switch (rule.freq) {
    case 'DAILY':
      next = addDays(from, rule.interval);
      break;
    case 'WEEKLY': {
      if (rule.byDay.length === 0) {
        next = addWeeks(from, rule.interval);
        break;
      }
      const days = [...rule.byDay].sort((a, b) => weekPosition(a) - weekPosition(b));
      const fromPos = weekPosition(WEEKDAYS[from.getDay()]);
      const laterThisWeek = days.find((d) => weekPosition(d) > fromPos);
      if (laterThisWeek) {
        next = addDays(from, weekPosition(laterThisWeek) - fromPos);
      } else {
        const weekStart = startOfWeek(from, { weekStartsOn: 1 });
        const target = addDays(addWeeks(weekStart, rule.interval), weekPosition(days[0]));
        next = new Date(target);
        next.setHours(from.getHours(), from.getMinutes(), from.getSeconds(), from.getMilliseconds());
      }
      break;
    }
    case 'MONTHLY':
      next = addMonths(from, rule.interval);
      break;
    case 'YEARLY':
      next = addYears(from, rule.interval);
      break;
  }
  if (rule.until && next.getTime() > rule.until.getTime()) return null;
  return next;
}

/** First date on/after `from` (same day allowed) that matches a weekly BYDAY rule. */
export function firstMatchingDay(byDay: Weekday[], from: Date): Date {
  for (let i = 0; i < 7; i += 1) {
    const candidate = addDays(from, i);
    if (byDay.includes(WEEKDAYS[candidate.getDay()])) return candidate;
  }
  return from;
}

const DAY_NAMES: Record<Weekday, string> = {
  MO: 'Mon',
  TU: 'Tue',
  WE: 'Wed',
  TH: 'Thu',
  FR: 'Fri',
  SA: 'Sat',
  SU: 'Sun',
};

/** Human label, e.g. "Every 2 weeks on Mon, Wed". */
export function describeRRule(rrule: string | null): string | null {
  if (!rrule) return null;
  const rule = parseRRule(rrule);
  if (!rule) return null;
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[rule.freq];
  if (
    rule.freq === 'WEEKLY' &&
    rule.interval === 1 &&
    rule.byDay.length === 5 &&
    WEEKDAY_SET.every((d) => rule.byDay.includes(d))
  ) {
    return `Every weekday${rule.count ? ` · ${rule.count} more times` : rule.until ? ` · until ${rule.until.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}`;
  }
  const base = rule.interval === 1 ? `Every ${unit}` : `Every ${rule.interval} ${unit}s`;
  const days = rule.freq === 'WEEKLY' && rule.byDay.length > 0 ? ` on ${rule.byDay.map((d) => DAY_NAMES[d]).join(', ')}` : '';
  const end = rule.count
    ? rule.count === 1
      ? ' · last time'
      : ` · ${rule.count} more times`
    : rule.until
      ? ` · until ${rule.until.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
      : '';
  return `${base}${days}${end}`;
}

export const REPEAT_PRESETS: readonly { label: string; rrule: string | null }[] = [
  { label: 'None', rrule: null },
  { label: 'Daily', rrule: 'FREQ=DAILY' },
  { label: 'Weekdays', rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
  { label: 'Weekly', rrule: 'FREQ=WEEKLY' },
  { label: 'Monthly', rrule: 'FREQ=MONTHLY' },
  { label: 'Yearly', rrule: 'FREQ=YEARLY' },
];
