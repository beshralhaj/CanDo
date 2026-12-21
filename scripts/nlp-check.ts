// Quick sanity check for the NLP parser and recurrence engine: npx tsx scripts/nlp-check.ts
import assert from 'node:assert/strict';

import { parseTaskInput } from '../src/features/tasks/nlp/parseTaskInput';
import { nextOccurrence, describeRRule } from '../src/features/tasks/recurrence';

const ref = new Date(2026, 11, 18, 9, 0); // Fri 18 Dec 2026, 09:00 local
const fmt = (ms: number | null) => (ms === null ? null : new Date(ms).toString().slice(0, 21));
const cases = [
  'Submit essay tomorrow at 5pm #school !high every week',
  'Pay rent on the 1st every month ~home !!',
  'Standup every weekday at 9:30am for 15 min',
  'Gym every mon, wed and fri 7am #health',
  'Call mom',
  'Read book 3 pomodoros next tuesday !low',
  'Workshop dec 22 from 2pm to 4pm #work/clients',
  'Water plants every other day',
];
for (const c of cases) {
  const p = parseTaskInput(c, ref);
  console.log(
    JSON.stringify({
      in: c,
      title: p.title,
      due: fmt(p.dueAt),
      start: fmt(p.startAt),
      allDay: p.isAllDay,
      pri: p.priority,
      tags: p.tags,
      rrule: p.rrule,
      repeat: describeRRule(p.rrule),
      dur: p.durationMin,
      pomo: p.estimatedPomodoros,
      list: p.listName,
    }),
  );
}
const fri = new Date(2026, 11, 18, 7, 0);
console.log('MWF after Fri →', nextOccurrence('FREQ=WEEKLY;BYDAY=MO,WE,FR', fri)?.toString().slice(0, 21));
console.log('Weekdays after Fri →', nextOccurrence('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', fri)?.toString().slice(0, 21));
console.log(
  'Biweekly MO after Wed →',
  nextOccurrence('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', new Date(2026, 11, 16, 8))
    ?.toString()
    .slice(0, 21),
);
console.log(
  'Monthly from Jan 31 →',
  nextOccurrence('FREQ=MONTHLY', new Date(2026, 0, 31))
    ?.toString()
    .slice(0, 21),
);
console.log('Until passed →', nextOccurrence('FREQ=DAILY;UNTIL=20261218', new Date(2026, 11, 18)));

// Weekday lists, however they are separated, keep every day and leave a clean title.
for (const [input, title, byDay] of [
  ['Gym every Mon Wed Fri 7am #health', 'Gym', 'MO,WE,FR'],
  ['Gym every mon, wed and fri 7am #health', 'Gym', 'MO,WE,FR'],
  ['Read every tue thu', 'Read', 'TU,TH'],
  ['Swim every sat & sun', 'Swim', 'SA,SU'],
  ['Review every mon/fri', 'Review', 'MO,FR'],
] as const) {
  const p = parseTaskInput(input, ref);
  assert.equal(p.title, title, input);
  assert.equal(p.rrule, `FREQ=WEEKLY;BYDAY=${byDay}`, input);
}
// A day name inside another word is not a recurrence day.
assert.equal(parseTaskInput('Run every monday sunset', ref).rrule, 'FREQ=WEEKLY;BYDAY=MO');
// A bare "weekend" is part of the title; an explicit day and time still win.
{
  const p = parseTaskInput('Plan weekend trip sat 11am', ref);
  assert.equal(p.title, 'Plan weekend trip');
  assert.equal(p.isAllDay, false);
  assert.equal(new Date(p.dueAt ?? 0).getDay(), 6);
  assert.equal(new Date(p.dueAt ?? 0).getHours(), 11);
  assert.equal(parseTaskInput('Weekend getaway', ref).title, 'Weekend getaway');
  assert.equal(parseTaskInput('Weekend getaway', ref).dueAt, null);
  assert.equal(parseTaskInput('Clean garage this weekend', ref).title, 'Clean garage');
  assert.notEqual(parseTaskInput('Clean garage this weekend', ref).dueAt, null);
}
console.log('All NLP assertions passed.');
