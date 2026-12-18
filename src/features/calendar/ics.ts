import { normaliseTimeZone, wallTimeToEpoch, type WallTime } from './timezone';

/**
 * Dependency-free iCalendar (RFC 5545) reader for calendar subscriptions.
 * Handles line folding, escaping, TZID / UTC / floating / all-day times, DURATION,
 * RRULE (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY incl. ordinals,
 * BYMONTHDAY), EXDATE, RECURRENCE-ID overrides and STATUS:CANCELLED.
 * Recurring events are expanded into concrete instances inside a time window.
 */

export interface IcsEvent {
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: number;
  endAt: number | null;
  isAllDay: boolean;
  rrule: string | null;
}

interface IcsTime {
  wall: WallTime;
  /** IANA zone, 'UTC', or null for floating local time. */
  zone: string | null;
  dateOnly: boolean;
}

interface Property {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface RawEvent {
  uid: string;
  summary: string;
  description: string | null;
  location: string | null;
  start: IcsTime | null;
  end: IcsTime | null;
  durationMs: number | null;
  rrule: string | null;
  exdates: number[];
  recurrenceId: number | null;
  cancelled: boolean;
}

export function unfoldLines(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    .filter((l) => l.length > 0);
}

function parseProperty(line: string): Property | null {
  // NAME;PARAM=a;PARAM="b:c":VALUE  — the first ':' outside quotes ends the parameters.
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ':' && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const [name, ...rawParams] = head.split(';');
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_m, ch: string) => (ch === 'n' || ch === 'N' ? '\n' : ch));
}

function parseTime(prop: Property): IcsTime | null {
  const v = prop.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  const dateOnly = prop.params.VALUE === 'DATE' || h === undefined;
  const wall: WallTime = {
    year: Number(y),
    month: Number(mo),
    day: Number(d),
    hour: dateOnly ? 0 : Number(h),
    minute: dateOnly ? 0 : Number(mi),
    second: dateOnly ? 0 : Number(s ?? '0'),
  };
  let zone: string | null = null;
  if (!dateOnly) {
    if (z) zone = 'UTC';
    else if (prop.params.TZID) zone = normaliseTimeZone(prop.params.TZID);
  }
  return { wall, zone, dateOnly };
}

function toEpoch(t: IcsTime): number {
  // All-day dates are anchored at local midnight, like all-day tasks.
  return t.dateOnly ? new Date(t.wall.year, t.wall.month - 1, t.wall.day).getTime() : wallTimeToEpoch(t.wall, t.zone);
}

/** ISO-8601 duration (P1D, PT1H30M, -PT15M) → ms. */
export function parseDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms = ((Number(w ?? 0) * 7 + Number(d ?? 0)) * 86400 + Number(h ?? 0) * 3600 + Number(mi ?? 0) * 60 + Number(s ?? 0)) * 1000;
  return sign === '-' ? -ms : ms;
}

function readEvents(lines: string[]): RawEvent[] {
  const events: RawEvent[] = [];
  let current: RawEvent | null = null;
  let nested = 0; // VALARM etc. inside VEVENT
  for (const line of lines) {
    const prop = parseProperty(line);
    if (!prop) continue;
    if (prop.name === 'BEGIN') {
      if (prop.value.toUpperCase() === 'VEVENT' && current === null) {
        current = { uid: '', summary: '', description: null, location: null, start: null, end: null, durationMs: null, rrule: null, exdates: [], recurrenceId: null, cancelled: false };
      } else if (current) nested += 1;
      continue;
    }
    if (prop.name === 'END') {
      if (current && nested > 0) nested -= 1;
      else if (current && prop.value.toUpperCase() === 'VEVENT') {
        events.push(current);
        current = null;
      }
      continue;
    }
    if (!current || nested > 0) continue;
    switch (prop.name) {
      case 'UID':
        current.uid = prop.value.trim();
        break;
      case 'SUMMARY':
        current.summary = unescapeText(prop.value).trim();
        break;
      case 'DESCRIPTION':
        current.description = unescapeText(prop.value).trim() || null;
        break;
      case 'LOCATION':
        current.location = unescapeText(prop.value).trim() || null;
        break;
      case 'DTSTART':
        current.start = parseTime(prop);
        break;
      case 'DTEND':
        current.end = parseTime(prop);
        break;
      case 'DURATION':
        current.durationMs = parseDuration(prop.value);
        break;
      case 'RRULE':
        current.rrule = prop.value.trim();
        break;
      case 'EXDATE':
        for (const part of prop.value.split(',')) {
          const t = parseTime({ ...prop, value: part });
          if (t) current.exdates.push(toEpoch(t));
        }
        break;
      case 'RECURRENCE-ID': {
        const t = parseTime(prop);
        if (t) current.recurrenceId = toEpoch(t);
        break;
      }
      case 'STATUS':
        current.cancelled = prop.value.trim().toUpperCase() === 'CANCELLED';
        break;
      default:
        break;
    }
  }
  return events;
}

// ───────────────────────── Recurrence expansion ─────────────────────────

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

interface IcsRule {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  until: number | null;
  byDay: { ord: number; day: number }[];
  byMonthDay: number[];
}

function parseIcsRule(rrule: string): IcsRule | null {
  const map = new Map<string, string>();
  for (const pair of rrule.replace(/^RRULE:/i, '').split(';')) {
    const [k, v] = pair.split('=');
    if (k && v) map.set(k.toUpperCase(), v.toUpperCase());
  }
  const freq = map.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  let until: number | null = null;
  const u = map.get('UNTIL');
  if (u) {
    const t = parseTime({ name: 'UNTIL', params: {}, value: u });
    if (t) until = t.dateOnly ? new Date(t.wall.year, t.wall.month - 1, t.wall.day, 23, 59, 59).getTime() : toEpoch(t);
  }
  const byDay = (map.get('BYDAY') ?? '')
    .split(',')
    .map((s) => {
      const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(s.trim());
      return m ? { ord: m[1] ? Number(m[1]) : 0, day: DAY_CODES.indexOf(m[2]) } : null;
    })
    .filter((x): x is { ord: number; day: number } => x !== null);
  const byMonthDay = (map.get('BYMONTHDAY') ?? '')
    .split(',')
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n !== 0 && Math.abs(n) <= 31);
  return {
    freq,
    interval: Math.max(1, Number(map.get('INTERVAL') ?? '1') || 1),
    count: map.has('COUNT') ? Math.max(1, Number(map.get('COUNT')) || 1) : null,
    until,
    byDay,
    byMonthDay,
  };
}

/** Naive date arithmetic in "UTC space" on wall-clock values (no DST jumps). */
function naive(w: WallTime): Date {
  return new Date(Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second));
}

function wallOf(d: Date): WallTime {
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() };
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Candidate days of one month for MONTHLY BYDAY/BYMONTHDAY rules (sorted). */
function monthCandidates(year: number, month0: number, rule: IcsRule, startDay: number): number[] {
  const dim = daysInMonth(year, month0);
  const out = new Set<number>();
  for (const md of rule.byMonthDay) {
    const day = md > 0 ? md : dim + md + 1;
    if (day >= 1 && day <= dim) out.add(day);
  }
  for (const { ord, day } of rule.byDay) {
    const matches: number[] = [];
    for (let d = 1; d <= dim; d += 1) if (new Date(Date.UTC(year, month0, d)).getUTCDay() === day) matches.push(d);
    if (ord === 0) matches.forEach((d) => out.add(d));
    else {
      const pick = ord > 0 ? matches[ord - 1] : matches[matches.length + ord];
      if (pick !== undefined) out.add(pick);
    }
  }
  if (rule.byMonthDay.length === 0 && rule.byDay.length === 0 && startDay <= dim) out.add(startDay);
  return [...out].sort((a, b) => a - b);
}

const MAX_INSTANCES = 1500;

/** Expands a recurring event's start times (epoch ms) that fall inside [from, to). */
export function expandStarts(start: IcsTime, rrule: string, from: number, to: number): number[] {
  const rule = parseIcsRule(rrule);
  const first = toEpoch(start);
  if (!rule) return first >= from && first < to ? [first] : [];
  const base = naive(start.wall);
  const out: number[] = [];
  let produced = 0;
  const emit = (d: Date): boolean => {
    const epoch = start.dateOnly ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime() : wallTimeToEpoch(wallOf(d), start.zone);
    if (epoch < first) return true;
    if (rule.until !== null && epoch > rule.until) return false;
    produced += 1;
    if (rule.count !== null && produced > rule.count) return false;
    if (epoch >= to) return false;
    if (epoch >= from) out.push(epoch);
    return out.length < MAX_INSTANCES;
  };

  const time = [base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds()] as const;
  // Guard against pathological rules: at most ~40 years of periods.
  for (let period = 0; period < 15000; period += 1) {
    if (rule.freq === 'DAILY') {
      const d = new Date(base.getTime() + period * rule.interval * 86400000);
      if (rule.byDay.length > 0 && !rule.byDay.some((b) => b.day === d.getUTCDay())) continue;
      if (!emit(d)) break;
    } else if (rule.freq === 'WEEKLY') {
      const weekStart = new Date(base.getTime() - ((base.getUTCDay() + 6) % 7) * 86400000 + period * rule.interval * 7 * 86400000);
      const days = rule.byDay.length > 0 ? rule.byDay.map((b) => (b.day + 6) % 7).sort((a, b) => a - b) : [(base.getUTCDay() + 6) % 7];
      let keep = true;
      for (const offset of days) {
        const d = new Date(Date.UTC(weekStart.getUTCFullYear(), weekStart.getUTCMonth(), weekStart.getUTCDate() + offset, ...time));
        if (!emit(d)) {
          keep = false;
          break;
        }
      }
      if (!keep) break;
    } else if (rule.freq === 'MONTHLY') {
      const monthIndex = base.getUTCMonth() + period * rule.interval;
      const year = base.getUTCFullYear() + Math.floor(monthIndex / 12);
      const month0 = ((monthIndex % 12) + 12) % 12;
      let keep = true;
      for (const day of monthCandidates(year, month0, rule, base.getUTCDate())) {
        if (!emit(new Date(Date.UTC(year, month0, day, ...time)))) {
          keep = false;
          break;
        }
      }
      if (!keep) break;
    } else {
      const year = base.getUTCFullYear() + period * rule.interval;
      if (base.getUTCMonth() === 1 && base.getUTCDate() === 29 && daysInMonth(year, 1) < 29) continue;
      if (!emit(new Date(Date.UTC(year, base.getUTCMonth(), base.getUTCDate(), ...time)))) break;
    }
  }
  return out;
}

/** Parses a feed into concrete event instances overlapping [from, to). */
export function parseIcs(text: string, from: number, to: number): IcsEvent[] {
  const raw = readEvents(unfoldLines(text));
  const overrides = new Map<string, RawEvent[]>();
  for (const e of raw) {
    if (e.recurrenceId !== null) {
      const list = overrides.get(e.uid) ?? [];
      list.push(e);
      overrides.set(e.uid, list);
    }
  }
  const out: IcsEvent[] = [];
  const pushInstance = (e: RawEvent, startAt: number, length: number | null) => {
    out.push({
      uid: e.uid || `${e.summary}-${startAt}`,
      title: e.summary || '(No title)',
      description: e.description,
      location: e.location,
      startAt,
      endAt: length === null ? null : startAt + length,
      isAllDay: e.start?.dateOnly ?? false,
      rrule: e.rrule,
    });
  };

  for (const e of raw) {
    if (!e.start) continue;
    const startEpoch = toEpoch(e.start);
    const length = e.end ? toEpoch(e.end) - startEpoch : e.durationMs !== null ? e.durationMs : e.start.dateOnly ? 86400000 : null;
    if (e.recurrenceId !== null) {
      if (!e.cancelled && startEpoch < to && startEpoch + Math.max(0, length ?? 0) >= from) pushInstance(e, startEpoch, length);
      continue;
    }
    if (e.cancelled) continue;
    if (!e.rrule) {
      if (startEpoch < to && startEpoch + Math.max(0, length ?? 0) >= from) pushInstance(e, startEpoch, length);
      continue;
    }
    const replaced = new Set((overrides.get(e.uid) ?? []).map((o) => o.recurrenceId));
    const excluded = new Set(e.exdates);
    for (const s of expandStarts(e.start, e.rrule, from - Math.max(0, length ?? 0), to)) {
      if (excluded.has(s) || replaced.has(s)) continue;
      pushInstance(e, s, length);
    }
  }
  return out.sort((a, b) => a.startAt - b.startAt);
}

/** Calendar name advertised by the feed (X-WR-CALNAME), if any. */
export function feedName(text: string): string | null {
  for (const line of unfoldLines(text.slice(0, 20000))) {
    const p = parseProperty(line);
    if (p?.name === 'X-WR-CALNAME') return unescapeText(p.value).trim() || null;
    if (p?.name === 'BEGIN' && p.value.toUpperCase() === 'VEVENT') break;
  }
  return null;
}
