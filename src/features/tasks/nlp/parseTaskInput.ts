import * as chrono from 'chrono-node';
import { addDays, addMonths, startOfDay } from 'date-fns';

import { buildRRule, firstMatchingDay, WEEKDAY_SET, type Weekday } from '../recurrence';
import type { Priority } from '../types';

/**
 * Natural-language quick-add parser.
 *
 *   "Submit essay tomorrow at 5pm #school !high every week"
 *   → title "Submit essay", due tomorrow 17:00, tags [school], priority 3, rrule FREQ=WEEKLY
 *
 * Grammar (order-independent, case-insensitive):
 *   #tag            tag (letters, digits, _ - /)
 *   ~list           target list by name
 *   !high !med !low !none, !3 !2 !1 !0, !!! !!     priority
 *   every day|week|month|year, daily, weekly, every 2 weeks, every other month,
 *   every weekday, every mon, wed and fri, every tue thu   recurrence (RRULE)
 *   for 30m | for 1.5 hours                         duration
 *   3 pomodoros | 🍅3                               estimated pomodoros
 *   anything chrono-node understands                due date / time / range
 */
export type TokenKind = 'date' | 'tag' | 'priority' | 'repeat' | 'list' | 'duration' | 'pomodoro';

export interface ParsedToken {
  kind: TokenKind;
  text: string;
}

export interface ParsedTaskInput {
  title: string;
  dueAt: number | null;
  startAt: number | null;
  isAllDay: boolean;
  priority: Priority | null;
  tags: string[];
  rrule: string | null;
  durationMin: number | null;
  estimatedPomodoros: number | null;
  listName: string | null;
  tokens: ParsedToken[];
}

const PRIORITY_WORDS: Record<string, Priority> = {
  high: 3,
  hi: 3,
  h: 3,
  '3': 3,
  medium: 2,
  med: 2,
  m: 2,
  '2': 2,
  low: 1,
  lo: 1,
  l: 1,
  '1': 1,
  none: 0,
  no: 0,
  '0': 0,
};

const DAY_PATTERN = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';

const DAY_TO_RRULE: Record<string, Weekday> = {
  mon: 'MO',
  tue: 'TU',
  wed: 'WE',
  thu: 'TH',
  fri: 'FR',
  sat: 'SA',
  sun: 'SU',
};

const UNIT_TO_FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' } as const;
type Unit = keyof typeof UNIT_TO_FREQ;

const ADVERB_TO_FREQ: Record<string, (typeof UNIT_TO_FREQ)[Unit]> = {
  daily: 'DAILY',
  weekly: 'WEEKLY',
  monthly: 'MONTHLY',
  yearly: 'YEARLY',
  annually: 'YEARLY',
};

interface RepeatMatch {
  rrule: string;
  byDay: Weekday[];
}

/** Cuts the first match of `re` out of `text`, returning [match | null, rest]. */
function extract(text: string, re: RegExp): [RegExpExecArray | null, string] {
  const match = re.exec(text);
  if (!match) return [null, text];
  const rest = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
  return [match, rest];
}

function parseRepeat(input: string): [RepeatMatch | null, string, string | null] {
  let match: RegExpExecArray | null;
  let rest: string;

  [match, rest] = extract(input, /\b(?:every\s+weekday|on\s+weekdays|weekdays)\b/i);
  if (match) {
    return [{ rrule: buildRRule({ freq: 'WEEKLY', byDay: [...WEEKDAY_SET] }), byDay: [...WEEKDAY_SET] }, rest, match[0]];
  }

  const dayList = new RegExp(`\\bevery\\s+(other\\s+)?(${DAY_PATTERN}(?:(?:\\s*(?:,|and|&|/)\\s*|\\s+)${DAY_PATTERN})*)\\b`, 'i');
  [match, rest] = extract(input, dayList);
  if (match) {
    const days = (match[2].toLowerCase().match(new RegExp(DAY_PATTERN, 'gi')) ?? [])
      .map((d) => DAY_TO_RRULE[d.slice(0, 3).toLowerCase()])
      .filter((d): d is Weekday => d !== undefined);
    const byDay = [...new Set(days)];
    const rrule = buildRRule({ freq: 'WEEKLY', interval: match[1] ? 2 : 1, byDay });
    return [{ rrule, byDay }, rest, match[0]];
  }

  [match, rest] = extract(input, /\bevery\s+(\d+|other)\s+(day|week|month|year)s?\b/i);
  if (match) {
    const interval = match[1].toLowerCase() === 'other' ? 2 : Math.max(1, Number.parseInt(match[1], 10));
    const unit = match[2].toLowerCase() as Unit;
    return [{ rrule: buildRRule({ freq: UNIT_TO_FREQ[unit], interval }), byDay: [] }, rest, match[0]];
  }

  [match, rest] = extract(input, /\bevery\s+(day|week|month|year)\b/i);
  if (match) {
    const unit = match[1].toLowerCase() as Unit;
    return [{ rrule: buildRRule({ freq: UNIT_TO_FREQ[unit] }), byDay: [] }, rest, match[0]];
  }

  [match, rest] = extract(input, /\b(daily|weekly|monthly|yearly|annually)\b/i);
  if (match) {
    const freq = ADVERB_TO_FREQ[match[1].toLowerCase()];
    return [{ rrule: buildRRule({ freq }), byDay: [] }, rest, match[0]];
  }

  return [null, input, null];
}

/** Removes connector words left dangling after the date phrase was cut out. */
function cleanTitle(text: string): string {
  let title = text.replace(/\s+/g, ' ').trim();
  const dangling = /\s+(?:by|on|at|due|due on|due by|from|starting|in)$/i;
  while (dangling.test(title)) title = title.replace(dangling, '').trim();
  title = title.replace(/^(?:on|at|by)\s+/i, '').trim();
  return title.replace(/[,;:-]+$/, '').trim();
}

export function parseTaskInput(input: string, reference: Date = new Date()): ParsedTaskInput {
  const tokens: ParsedToken[] = [];
  let text = ` ${input} `;

  // Tags
  const tags: string[] = [];
  text = text.replace(/(^|\s)#([\p{L}\p{N}_\-/]+)/gu, (_m, lead: string, tag: string) => {
    if (!tags.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    tokens.push({ kind: 'tag', text: `#${tag}` });
    return lead;
  });

  // Target list
  let listName: string | null = null;
  let match: RegExpExecArray | null;
  [match, text] = extract(text, /(?:^|\s)~([\p{L}\p{N}_-]+)/u);
  if (match) {
    listName = match[1];
    tokens.push({ kind: 'list', text: `~${match[1]}` });
  }

  // Priority
  let priority: Priority | null = null;
  [match, text] = extract(text, /(?:^|\s)!(high|hi|h|medium|med|m|low|lo|l|none|no|[0-3])(?=\s|$)/i);
  if (match) {
    priority = PRIORITY_WORDS[match[1].toLowerCase()] ?? null;
    tokens.push({ kind: 'priority', text: match[0].trim() });
  } else {
    [match, text] = extract(text, /(?:^|\s)(!{2,3})(?=\s|$)/);
    if (match) {
      priority = match[1].length === 3 ? 3 : 2;
      tokens.push({ kind: 'priority', text: match[1] });
    }
  }

  // Recurrence (before chrono, which would otherwise read "every monday" as "monday")
  const [repeat, afterRepeat, repeatText] = parseRepeat(text);
  text = afterRepeat;
  if (repeatText) tokens.push({ kind: 'repeat', text: repeatText.trim() });

  // Duration
  let durationMin: number | null = null;
  [match, text] = extract(text, /\bfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|mins?|minutes?)\b/i);
  if (match) {
    const amount = Number.parseFloat(match[1]);
    durationMin = Math.round(match[2].toLowerCase().startsWith('h') ? amount * 60 : amount);
    tokens.push({ kind: 'duration', text: match[0].trim() });
  }

  // Estimated pomodoros
  let estimatedPomodoros: number | null = null;
  [match, text] = extract(text, /(?:🍅\s*(\d+))|(?:\b(\d+)\s*pomo(?:doro)?s?\b)/iu);
  if (match) {
    estimatedPomodoros = Number.parseInt(match[1] ?? match[2] ?? '0', 10) || null;
    tokens.push({ kind: 'pomodoro', text: match[0].trim() });
  }

  // Dates & times
  let dueAt: number | null = null;
  let startAt: number | null = null;
  let isAllDay = true;

  // "on the 1st" / "the 15th": next such day of month (chrono needs a month name for these).
  [match, text] = extract(text, /\b(?:on\s+)?the\s+([12]?\d|3[01])(?:st|nd|rd|th)\b/i);
  if (match) {
    const day = Number.parseInt(match[1], 10);
    const today = startOfDay(reference);
    let candidate = new Date(today.getFullYear(), today.getMonth(), day);
    if (candidate.getTime() < today.getTime()) {
      const nextMonth = addMonths(new Date(today.getFullYear(), today.getMonth(), 1), 1);
      candidate = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), day);
    }
    dueAt = candidate.getTime();
    tokens.push({ kind: 'date', text: match[0].trim() });
  }

  const result = dueAt === null ? pickDateResult(chrono.parse(text, reference, { forwardDate: true })) : undefined;
  if (result) {
    const start = result.start.date();
    const hasTime = result.start.isCertain('hour');
    isAllDay = !hasTime;
    if (result.end) {
      startAt = hasTime ? start.getTime() : startOfDay(start).getTime();
      const end = result.end.date();
      dueAt = hasTime ? end.getTime() : startOfDay(end).getTime();
      if (hasTime && durationMin === null) {
        durationMin = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
      }
    } else {
      dueAt = hasTime ? start.getTime() : startOfDay(start).getTime();
    }
    tokens.push({ kind: 'date', text: result.text });
    text = `${text.slice(0, result.index)} ${text.slice(result.index + result.text.length)}`;

    // "every mon, wed 7am": a bare time must land on the first matching weekday, not just tomorrow.
    const dayIsExplicit = result.start.isCertain('day') || result.start.isCertain('weekday');
    if (repeat && repeat.byDay.length > 0 && !dayIsExplicit && !result.end && dueAt !== null) {
      const timed = new Date(dueAt);
      const align = (from: Date): Date => {
        const day = firstMatchingDay(repeat.byDay, startOfDay(from));
        day.setHours(timed.getHours(), timed.getMinutes(), 0, 0);
        return day;
      };
      let aligned = align(reference);
      if (aligned.getTime() < reference.getTime()) aligned = align(addDays(reference, 1));
      dueAt = aligned.getTime();
    }
  }

  // A repeating task with no explicit date starts on its first matching day.
  if (repeat && dueAt === null) {
    const today = startOfDay(reference);
    dueAt = (repeat.byDay.length > 0 ? firstMatchingDay(repeat.byDay, today) : today).getTime();
    isAllDay = true;
  }

  const title = cleanTitle(text);

  return {
    title: title.length > 0 ? title : input.trim(),
    dueAt,
    startAt,
    isAllDay,
    priority,
    tags,
    rrule: repeat ? repeat.rrule : null,
    durationMin,
    estimatedPomodoros,
    listName,
    tokens,
  };
}

/**
 * chrono reads a bare "weekend" as Saturday, which turns "Plan weekend trip sat 11am" into an all-day task titled
 * "Plan trip sat 11am". "weekend" only counts as a date when it's anchored ("this weekend", "next weekend",
 * "on the weekend"), and of what's left a result with a time wins over a date-only one.
 */
function pickDateResult(results: chrono.ParsedResult[]): chrono.ParsedResult | undefined {
  const usable = results.filter((r) => !/^(?:the\s+)?weekend$/i.test(r.text.trim()));
  return usable.find((r) => r.start.isCertain('hour')) ?? usable[0];
}
