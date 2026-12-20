/**
 * Phase 2–5 data-layer checks against the real migrations and repositories (node:sqlite).
 * Usage: npm run check:db  (runs after db-check.ts)
 */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { addDays, startOfDay } from 'date-fns';

import { migrateDbIfNeeded } from '../src/db/database';
import { applyAction, applyAddTask, applyReschedule, countTasks, extractActions, resolveRef, type AddTaskAction } from '../src/features/ai/actions';
import { buildContext, taskRef } from '../src/features/ai/context';
import { createBackup, parseBackup, restoreBackup, summariseBackup } from '../src/features/backup/backup';
import { createSection, getBoard, moveTaskToColumn } from '../src/features/board/boardRepository';
import { addSubscription, getEventsInRange, storeFeed } from '../src/features/calendar/calendarRepository';
import { parseIcs } from '../src/features/calendar/ics';
import { wallTimeToEpoch } from '../src/features/calendar/timezone';
import { getCountdowns, nextTarget, remaining, saveCountdown } from '../src/features/countdowns/countdownRepository';
import { EMPTY_FILTER, matchesFilter } from '../src/features/filters/filters';
import { getFocusSummary, recordFocusSession } from '../src/features/focus/focusRepository';
import { createHabit, currentStreak, dayKey, getHabitDetail, setHabitLog } from '../src/features/habits/habitRepository';
import { createList } from '../src/features/lists/listRepository';
import { getMatrix } from '../src/features/matrix/matrixRepository';
import { buildWebhookPayload, deliverDueWebhooks } from '../src/features/reminders/delivery';
import { distanceM } from '../src/features/reminders/geo';
import {
  acknowledgeReminder,
  addLocationReminder,
  addTaskReminder,
  describeReminder,
  getActivePlaceReminders,
  getPendingNotifications,
  getTaskReminders,
  isValidWebhookUrl,
  PERSISTENT_REPEATS,
  setReminderOptions,
} from '../src/features/reminders/reminderRepository';
import { markSynced, pendingChangeCount, readOutboxBatch } from '../src/features/sync/outbox';
import { getListTaskOrder, reorderTask, setListTaskOrder } from '../src/features/tasks/ordering';
import { buildRRule, describeRRule, parseRRule, rruleForNextInstance } from '../src/features/tasks/recurrence';
import {
  deleteCustomSmartList,
  getCustomSmartList,
  getCustomSmartListTasks,
  parseRules,
  saveCustomSmartList,
} from '../src/features/smartlists/customSmartLists';
import { search, toFtsQuery } from '../src/features/search/searchRepository';
import { getWeeklyStats, weekRange } from '../src/features/stats/statsRepository';
import { getTotalXp, levelFor } from '../src/features/stats/xp';
import { addComment, addTagToTask, deleteTag, getTagDetail, getTagDetails, saveTag } from '../src/features/tasks/taskDetailsRepository';
import {
  completeTask,
  createTaskFromText,
  getSubtasks,
  getTask,
  getTasksForList,
  purgeTask,
  queryTaskItems,
  trashTask,
  uncompleteTask,
  updateTask,
} from '../src/features/tasks/taskRepository';

import { loadFocusData, loadHabitsData, loadProgressData, loadWidgetTasks } from '../src/widget/widgetData';
import { applyImport } from '../src/features/import/applyImport';
import { draftFromShared } from '../src/features/share/sharedText';
import { buildSnapshot, mergeSnapshots, parseSnapshot } from '../src/features/sync/snapshot';
import { runCloudSync } from '../src/features/sync/cloudSync';
import { deriveKeys, openText, sealText, unwrapKey, wrapKey } from '../src/features/account/crypto';
import { replaceDataKey, unlockDataKey } from '../src/features/account/keys';
import { AccountError, createSupabaseClient, type Session } from '../src/features/account/supabaseClient';
import { parseGoogleEvents } from '../src/features/google/googleCalendarParse';
import { countImported, parseExportFile, readExport } from '../src/features/import/importers';
import { NodeDb } from './node-db';

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'X-WR-CALNAME:Team calendar',
  'BEGIN:VEVENT',
  'UID:standup',
  'DTSTART:20270104T150000Z',
  'DTEND:20270104T153000Z',
  'SUMMARY:Standup\\, daily',
  'RRULE:FREQ=DAILY;COUNT=5',
  'EXDATE:20270106T150000Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:standup',
  'RECURRENCE-ID:20270107T150000Z',
  'DTSTART:20270107T170000Z',
  'DTEND:20270107T173000Z',
  'SUMMARY:Standup (moved)',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:ny',
  'DTSTART;TZID=America/New_York:20270110T090000',
  'DTEND;TZID=America/New_York:20270110T100000',
  'SUMMARY:NY meet',
  ' ing',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:board',
  'DTSTART;VALUE=DATE:20270201',
  'SUMMARY:Board review',
  'RRULE:FREQ=MONTHLY;BYDAY=1MO;COUNT=3',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:gone',
  'DTSTART:20270120T100000Z',
  'SUMMARY:Cancelled thing',
  'STATUS:CANCELLED',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

async function main() {
  const raw = new DatabaseSync(':memory:');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = new NodeDb(raw) as any;
  const getTasksForListLocal = (listId: string) => getTasksForList(db, listId, { includeCompleted: false });
  await migrateDbIfNeeded(db);

  // ── ICS parsing & timezone ────────────────────────────────────────────────
  const from = new Date(2027, 0, 1).getTime();
  const to = new Date(2027, 5, 1).getTime();
  const events = parseIcs(ICS, from, to);
  const standups = events.filter((e) => e.uid === 'standup').sort((a, b) => a.startAt - b.startAt);
  assert.deepEqual(
    standups.map((e) => new Date(e.startAt).toISOString()),
    ['2027-01-04T15:00:00.000Z', '2027-01-05T15:00:00.000Z', '2027-01-07T17:00:00.000Z', '2027-01-08T15:00:00.000Z'],
    'COUNT, EXDATE and RECURRENCE-ID override',
  );
  assert.equal(standups[0].title, 'Standup, daily');
  assert.equal(standups[2].title, 'Standup (moved)');
  const ny = events.find((e) => e.uid === 'ny');
  assert.equal(ny?.title, 'NY meeting', 'folded lines are unfolded');
  assert.equal(new Date(ny?.startAt ?? 0).toISOString(), '2027-01-10T14:00:00.000Z', 'TZID America/New_York (EST)');
  const board = events.filter((e) => e.uid === 'board').map((e) => e.startAt);
  assert.deepEqual(
    board,
    [new Date(2027, 1, 1).getTime(), new Date(2027, 2, 1).getTime(), new Date(2027, 3, 5).getTime()],
    'first Monday monthly, all-day local',
  );
  assert.ok(!events.some((e) => e.uid === 'gone'), 'cancelled events dropped');
  assert.equal(wallTimeToEpoch({ year: 2027, month: 7, day: 1, hour: 9, minute: 0, second: 0 }, 'Europe/Berlin'), Date.UTC(2027, 6, 1, 7, 0, 0), 'CEST offset');
  const subId = await addSubscription(db, { name: 'Calendar', url: 'webcal://example.com/team.ics', color: '#2F6FEB' });
  const stored = await storeFeed(db, subId, ICS, null, new Date(2027, 0, 1));
  assert.equal(stored, 8);
  assert.equal((await getEventsInRange(db, from, new Date(2027, 0, 9).getTime())).length, 4);
  await assert.rejects(addSubscription(db, { name: 'Dup', url: 'https://example.com/team.ics', color: '#000000' }), /already/i);
  console.log('✓ ICS: recurrence, EXDATE, overrides, TZID, folding, cancelled, storage, duplicate guard');

  // ── XP & levels ───────────────────────────────────────────────────────────
  assert.deepEqual(levelFor(0), { level: 1, into: 0, needed: 100, progress: 0, total: 0 });
  assert.equal(levelFor(100).level, 2);
  assert.equal(levelFor(299).level, 2);
  assert.equal(levelFor(300).level, 3);
  const xpTask = await createTaskFromText(db, 'Ship release !high');
  assert.ok(xpTask);
  await completeTask(db, xpTask);
  assert.equal(await getTotalXp(db), 25, 'task XP = 10 + 5 × priority');
  await uncompleteTask(db, xpTask);
  assert.equal(await getTotalXp(db), 0, 'uncompleting revokes XP');
  console.log('✓ XP awards, revokes and level curve');

  // ── Filters & Eisenhower matrix ───────────────────────────────────────────
  const today = startOfDay(new Date());
  const urgent = await createTaskFromText(db, 'Pay rent today !high');
  const later = await createTaskFromText(db, 'Plan garden !high');
  const chore = await createTaskFromText(db, 'Sort cables');
  assert.ok(urgent && later && chore);
  const { buckets } = await getMatrix(db);
  const where = (id: string) => buckets.findIndex((b) => b.some((t) => t.id === id));
  assert.equal(where(urgent), 0, 'high + due soon → Do first');
  assert.equal(where(later), 1, 'high, no date → Schedule');
  assert.equal(where(chore), 3, 'everything else → Later');
  const [urgentItem] = await queryTaskItems(db, 't.id = ?', [urgent]);
  assert.ok(matchesFilter(urgentItem, { ...EMPTY_FILTER, due: { kind: 'within', days: 1 } }));
  assert.ok(!matchesFilter(urgentItem, { ...EMPTY_FILTER, due: { kind: 'none' } }));
  console.log('✓ filter rules & matrix quadrants');

  // ── Kanban board ──────────────────────────────────────────────────────────
  const proj = await createList(db, { name: 'Launch', folderId: null, color: null });
  const doing = await createSection(db, proj, 'Doing');
  const card = await createTaskFromText(db, 'Write announcement ~launch');
  assert.ok(card);
  let cols = await getBoard(db, proj, 'section');
  assert.deepEqual(
    cols.map((c) => c.title),
    ['No section', 'Doing'],
  );
  await moveTaskToColumn(db, cols[0].tasks[0], 'section', doing);
  cols = await getBoard(db, proj, 'section');
  assert.equal(cols[1].tasks[0]?.id, card);
  const prio = await getBoard(db, proj, 'priority');
  await moveTaskToColumn(db, prio.find((c) => c.tasks.length)!.tasks[0], 'priority', 'p3');
  assert.equal((await getTask(db, card))?.priority, 3);
  const status = await getBoard(db, proj, 'status');
  await moveTaskToColumn(db, status[0].tasks[0], 'status', 's1');
  assert.equal((await getTask(db, card))?.status, 1);
  console.log('✓ board columns by section / priority / status + moves');

  // ── Habits ────────────────────────────────────────────────────────────────
  const ref = new Date(2027, 2, 10);
  const habit = await createHabit(db, { name: 'Read', icon: null, color: null, days: [], goalPerDay: 1, unit: null, reminderTime: null }, addDays(ref, -5));
  const day = (n: number) => dayKey(addDays(ref, n));
  await setHabitLog(db, habit, day(-4), 'done');
  await setHabitLog(db, habit, day(-3), 'done');
  await setHabitLog(db, habit, day(-2), 'skipped');
  await setHabitLog(db, habit, day(-1), 'done');
  const detail = await getHabitDetail(db, habit, ref);
  assert.ok(detail);
  assert.equal(detail.summary.currentStreak, 3, 'skip is neutral; today pending does not break');
  assert.equal(detail.summary.bestStreak, 3);
  const logs = new Map(detail.logs.map((l) => [l.day, l]));
  assert.equal(currentStreak(detail.summary, logs, addDays(ref, 1)), 0, 'a missed day breaks the streak');
  console.log('✓ habits: streaks, skips, best streak');

  // ── Countdowns ────────────────────────────────────────────────────────────
  const bday = new Date(2000, 4, 20).getTime();
  const cd = await saveCountdown(db, null, { title: 'Birthday', targetAt: bday, isAllDay: true, yearly: true, color: null, pinned: true });
  const [stored1] = await getCountdowns(db, { pinnedOnly: true });
  assert.equal(stored1.id, cd);
  assert.equal(nextTarget(stored1, new Date(2027, 4, 21).getTime()), new Date(2028, 4, 20).getTime(), 'yearly rolls over');
  assert.equal(remaining(new Date(2027, 4, 22).getTime(), true, new Date(2027, 4, 20, 15).getTime()).label, 'in 2 days');
  console.log('✓ countdowns: yearly targets & remaining labels');

  // ── Focus & stats ─────────────────────────────────────────────────────────
  const focusTask = await createTaskFromText(db, 'Deep work block');
  assert.ok(focusTask);
  // Never before midnight, so the "today" and "this week" sums below hold at any hour.
  const start = Math.max(Date.now() - 25 * 60000, today.getTime());
  await recordFocusSession(db, {
    taskId: focusTask,
    mode: 'pomodoro',
    phase: 'work',
    startedAt: start,
    endedAt: Date.now(),
    durationSec: 1500,
    completed: true,
  });
  assert.equal(
    await recordFocusSession(db, {
      taskId: null,
      mode: 'stopwatch',
      phase: 'work',
      startedAt: Date.now() - 10000,
      endedAt: Date.now(),
      durationSec: 10,
      completed: true,
    }),
    null,
    'sessions under 30 s ignored',
  );
  const ft = await getTask(db, focusTask);
  assert.equal(ft?.actualPomodoros, 1);
  assert.equal(ft?.actualFocusSec, 1500);
  const fsum = await getFocusSummary(db, today.getTime(), addDays(today, 1).getTime());
  assert.equal(fsum.pomodoros, 1);
  await completeTask(db, chore);
  const wr = weekRange(new Date(), 1);
  const stats = await getWeeklyStats(db, wr.from, wr.to);
  assert.ok(stats.completed >= 2);
  assert.ok(stats.focusMin >= 25);
  assert.equal(stats.days.length, 7);
  console.log('✓ focus sessions credit tasks; weekly stats', { completed: stats.completed, focusMin: stats.focusMin, level: stats.level.level });

  // ── Search ────────────────────────────────────────────────────────────────
  assert.equal(toFtsQuery('  pay "rent '), '"pay"* "rent"*', 'implicit AND of prefix terms');
  await updateTask(db, later, { notes: 'Tomatoes along the south fence' });
  await addComment(db, later, 'Ask neighbour about compost');
  const r1 = await search(db, 'tomato');
  assert.deepEqual(
    r1.tasks.map((t) => t.id),
    [later],
  );
  assert.ok(r1.snippets[later]?.includes('[Tomato'));
  const r2 = await search(db, 'compost');
  assert.equal(r2.comments[0]?.taskId, later);
  const r3 = await search(db, 'launch');
  assert.ok(r3.lists.some((l) => l.id === proj));
  console.log(`✓ search (${r1.usedFullText ? 'FTS5' : 'LIKE fallback'}): titles, notes snippets, comments, lists`);

  // ── Reminders ─────────────────────────────────────────────────────────────
  const remTask = await createTaskFromText(db, 'Dentist tomorrow 3pm');
  assert.ok(remTask);
  await addTaskReminder(db, remTask, { kind: 'relative', offsetMin: -60 });
  const pending = await getPendingNotifications(db, { from: Date.now(), defaultReminderMin: 10, limit: 40 });
  const dueAt = (await getTask(db, remTask))?.dueAt ?? 0;
  assert.ok(
    pending.some((p) => p.taskId === remTask && p.fireAt === dueAt - 3600000),
    'explicit reminder 1 h before',
  );
  assert.ok(!pending.some((p) => p.taskId === remTask && p.fireAt === dueAt - 600000), 'default reminder skipped when task has its own');
  console.log('✓ reminders: relative offsets, default reminder rules');

  // ── Kova actions ──────────────────────────────────────────────────────────
  const reply = [
    'Here is a plan.',
    '```cando-actions',
    JSON.stringify({
      actions: [
        {
          type: 'add_task',
          title: 'Launch website',
          due: '2027-04-01',
          priority: 2,
          list: 'launch',
          tags: ['#web'],
          checklist: ['Domain'],
          subtasks: [
            { title: 'Design', checklist: ['Wireframes', 'Palette'], subtasks: [{ title: 'Logo' }] },
            { title: 'Build', due: '2027-03-20T10:00' },
          ],
        },
        { type: 'reschedule', ref: `[${taskRef(focusTask)}]`, due: '2030-01-02T09:30', durationMin: 90, reason: 'Morning focus' },
        { type: 'nonsense' },
      ],
    }),
    '```',
  ].join('\n');
  const { text, actions } = extractActions(reply);
  assert.equal(text, 'Here is a plan.');
  assert.equal(actions.length, 2);
  const add = actions[0] as AddTaskAction;
  assert.equal(countTasks(add), 4);
  const rootId = await applyAddTask(db, add);
  const root = await getTask(db, rootId);
  assert.equal(root?.listId, proj);
  assert.equal(root?.priority, 2);
  const subs = await getSubtasks(db, rootId);
  assert.deepEqual(subs.map((s) => s.title).sort(), ['Build', 'Design']);
  assert.equal(subs.find((s) => s.title === 'Design')?.checklistCount, 2);
  assert.equal((await getSubtasks(db, subs.find((s) => s.title === 'Design')!.id))[0].title, 'Logo');
  assert.equal(subs.find((s) => s.title === 'Build')?.isAllDay, false);
  assert.equal((await resolveRef(db, taskRef(focusTask)))?.id, focusTask);
  assert.equal(await resolveRef(db, 'zz'), null);
  await applyReschedule(db, actions[1] as Exclude<(typeof actions)[number], AddTaskAction>);
  const moved = await getTask(db, focusTask);
  assert.equal(moved?.dueAt, new Date(2030, 0, 2, 9, 30).getTime());
  assert.equal(moved?.durationMin, 90);
  assert.ok(extractActions('```cando-actions\n{broken json\n```').text.includes('broken'), 'malformed blocks stay visible');
  const ctx = await buildContext(db, { tasks: true, lists: true, habits: true }, { start: '09:00', end: '18:00' });
  assert.ok(ctx.includes(taskRef(urgent)) && ctx.includes('Launch'));
  console.log('✓ Kova: action parsing, project breakdown tree, reschedule by ref, context');

  // ── Place reminders (migration 3) ─────────────────────────────────────────
  const errand = await createTaskFromText(db, 'Buy oat milk');
  assert.ok(errand);
  await addLocationReminder(db, errand, { latitude: 51.5007, longitude: -0.1246, radiusM: 50, event: 'enter', placeName: 'Market' });
  const placeRems = await getTaskReminders(db, errand);
  assert.equal(placeRems.length, 1);
  assert.equal(placeRems[0].spec.kind, 'location');
  assert.equal(describeReminder(placeRems[0].spec), 'Arriving at Market · 100 m', 'radius clamped to the 100 m geofence minimum');
  assert.equal((await getActivePlaceReminders(db)).length, 1);
  const pendingAll = await getPendingNotifications(db, { from: Date.now(), defaultReminderMin: null, limit: 100 });
  assert.ok(!pendingAll.some((n) => n.taskId === errand), 'place reminders are not time-scheduled');
  await completeTask(db, errand);
  assert.equal((await getActivePlaceReminders(db)).length, 0, 'completed tasks stop geofencing');
  const d = distanceM({ latitude: 51.5007, longitude: -0.1246 }, { latitude: 51.5033, longitude: -0.1196 });
  assert.ok(d > 400 && d < 470, `haversine distance ${d}`);
  console.log('✓ place reminders: storage, geofence set, haversine', { metres: Math.round(d) });

  // ── Custom smart lists ────────────────────────────────────────────────────
  const workList = await createList(db, { name: 'Work SL', folderId: null, color: '#2C3E50' });
  const w1 = await createTaskFromText(db, 'Ship report today !high #deep', { listId: workList });
  const w2 = await createTaskFromText(db, 'Email Sam #deep', { listId: workList });
  const w3 = await createTaskFromText(db, 'Personal errand today !high #deep');
  assert.ok(w1 && w2 && w3);
  const slId = await saveCustomSmartList(db, null, {
    name: 'Deep work',
    icon: 'flash',
    color: '#2C3E50',
    rules: { priorities: [3], due: { kind: 'within', days: 1 }, tags: ['DEEP'], listIds: [workList], status: 'open', sort: 'due' },
  });
  const sl = await getCustomSmartList(db, slId);
  assert.ok(sl);
  assert.deepEqual(
    (await getCustomSmartListTasks(db, sl.rules)).map((t) => t.id),
    [w1],
    'priority + due + tag (case-insensitive) + list all apply',
  );
  const broad = { ...sl.rules, priorities: [], due: { kind: 'any' as const }, listIds: [], sort: 'title' as const };
  assert.deepEqual(
    (await getCustomSmartListTasks(db, broad)).map((t) => t.title),
    ['Email Sam', 'Personal errand', 'Ship report'],
    'tag-only rule, A–Z sort',
  );
  await completeTask(db, w2);
  assert.equal((await getCustomSmartListTasks(db, { ...broad, status: 'done' })).length, 1, 'status = done');
  assert.equal((await getCustomSmartListTasks(db, { ...broad, status: 'all' })).length, 3, 'status = all');
  assert.deepEqual(parseRules('{"status":"bogus","sort":"x","priorities":[9,2]}'), { ...parseRules(null), priorities: [2] }, 'untrusted rules are sanitised');
  await deleteCustomSmartList(db, slId);
  assert.equal(await getCustomSmartList(db, slId), null);
  await saveCustomSmartList(db, null, { name: 'Kept for backup', icon: 'star', color: '#2C3E50', rules: broad });
  console.log('✓ custom smart lists: rules, sorting, status, sanitising, CRUD');

  // ── Custom repeat rules: COUNT and UNTIL ──────────────────────────────────
  assert.equal(buildRRule({ freq: 'WEEKLY', interval: 2, byDay: ['MO', 'WE'], count: 3 }), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=3');
  assert.equal(buildRRule({ freq: 'DAILY', until: new Date(2027, 0, 31) }), 'FREQ=DAILY;UNTIL=20270131');
  assert.equal(parseRRule('FREQ=DAILY;UNTIL=20270131')?.until?.getDate(), 31);
  assert.equal(rruleForNextInstance('FREQ=DAILY;COUNT=3'), 'FREQ=DAILY;COUNT=2');
  assert.equal(rruleForNextInstance('FREQ=DAILY;COUNT=1'), null);
  assert.equal(rruleForNextInstance('FREQ=DAILY'), 'FREQ=DAILY');
  assert.match(describeRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;COUNT=4') ?? '', /Every 2 weeks on Mon · 4 more times/);
  const counted = await createTaskFromText(db, 'Physio exercises today');
  await updateTask(db, counted, { rrule: 'FREQ=DAILY;COUNT=2' });
  const c1 = await completeTask(db, counted);
  assert.ok(c1.spawnedTaskId, 'COUNT=2 spawns one more');
  assert.equal((await getTask(db, c1.spawnedTaskId!))?.rrule, 'FREQ=DAILY;COUNT=1');
  const c2 = await completeTask(db, c1.spawnedTaskId!);
  assert.equal(c2.spawnedTaskId, null, 'the last occurrence spawns nothing');
  await uncompleteTask(db, c1.spawnedTaskId!, c2);
  await uncompleteTask(db, counted, c1);
  assert.equal((await getTask(db, counted))?.rrule, 'FREQ=DAILY;COUNT=2', 'undo restores the remaining count');
  console.log('✓ custom repeat: interval, weekdays, COUNT (spawn + undo), UNTIL');

  // ── Manual ordering ───────────────────────────────────────────────────────
  const orderList = await createList(db, { name: 'Ordered', folderId: null, color: null });
  const o1 = await createTaskFromText(db, 'Alpha', { listId: orderList });
  const o2 = await createTaskFromText(db, 'Bravo tomorrow', { listId: orderList });
  const o3 = await createTaskFromText(db, 'Charlie today', { listId: orderList });
  const titles = async () => (await getTasksForListLocal(orderList)).map((t) => t.title);
  assert.equal(await getListTaskOrder(db, orderList), 'smart');
  assert.deepEqual(await titles(), ['Charlie', 'Bravo', 'Alpha'], 'smart: by due date');
  await reorderTask(db, o1, null, o3); // Alpha to the top
  assert.equal(await getListTaskOrder(db, orderList), 'manual', 'dragging switches to manual');
  assert.deepEqual(await titles(), ['Alpha', 'Charlie', 'Bravo'], 'manual keeps the frozen smart order + the move');
  await reorderTask(db, o2, o1, o3);
  assert.deepEqual(await titles(), ['Alpha', 'Bravo', 'Charlie']);
  for (let i = 0; i < 60; i += 1) await reorderTask(db, i % 2 ? o2 : o3, o1, i % 2 ? o3 : o2); // squeeze → renumber
  assert.equal((await titles()).length, 3);
  const orderBoard = await getBoard(db, orderList, 'priority');
  assert.equal(orderBoard.find((col) => col.key === 'p0')?.tasks[0].title, 'Alpha', 'board respects manual order');
  await setListTaskOrder(db, orderList, 'smart');
  assert.deepEqual(await titles(), ['Charlie', 'Bravo', 'Alpha']);
  console.log('✓ manual ordering: freeze, midpoint inserts, renumber, board, back to smart');

  // ── Persistent + webhook reminders ────────────────────────────────────────
  const nag = await createTaskFromText(db, 'Take medicine');
  const nagAt = Date.now() + 3600000;
  const nagId = await addTaskReminder(db, nag, { kind: 'absolute', fireAt: nagAt });
  await setReminderOptions(db, nagId, { repeatEverySec: 300, channel: 'push', target: null });
  let pend = (await getPendingNotifications(db, { from: Date.now(), defaultReminderMin: null, limit: 100 })).filter((n) => n.reminderId === nagId);
  assert.equal(pend.length, PERSISTENT_REPEATS + 1, 'first fire + re-fires');
  assert.equal(pend[1].fireAt - pend[0].fireAt, 300000);
  await acknowledgeReminder(db, nagId);
  pend = (await getPendingNotifications(db, { from: Date.now(), defaultReminderMin: null, limit: 100 })).filter((n) => n.reminderId === nagId);
  assert.equal(pend.length, 0, 'acknowledged → re-fires stop');

  assert.ok(isValidWebhookUrl('https://ntfy.sh/topic'));
  assert.ok(isValidWebhookUrl('http://192.168.1.20:8123/api/webhook/x'), 'LAN http allowed');
  assert.ok(!isValidWebhookUrl('http://example.com/hook'), 'public http refused');
  assert.ok(!isValidWebhookUrl('javascript:alert(1)'));
  await assert.rejects(setReminderOptions(db, nagId, { repeatEverySec: null, channel: 'webhook', target: 'ftp://x' }));
  const hookTask = await createTaskFromText(db, 'Water the plants');
  const hookId = await addTaskReminder(db, hookTask, { kind: 'absolute', fireAt: Date.now() - 60000 });
  await setReminderOptions(db, hookId, { repeatEverySec: null, channel: 'webhook', target: 'https://hooks.example/abc' });
  assert.ok(
    !(await getPendingNotifications(db, { from: 0, defaultReminderMin: null, limit: 500 })).some((n) => n.reminderId === hookId),
    'webhooks are not notifications',
  );
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  const okFetch = (async (url: string, init: { body: string }) => {
    posts.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
    return { ok: true } as Response;
  }) as unknown as typeof fetch;
  assert.equal(await deliverDueWebhooks(db, okFetch), 1);
  assert.equal(posts[0].url, 'https://hooks.example/abc');
  assert.equal(posts[0].body.title, 'Water the plants');
  assert.ok(typeof posts[0].body.content === 'string' && typeof posts[0].body.text === 'string', 'Discord/Slack fields');
  assert.equal(await deliverDueWebhooks(db, okFetch), 0, 'sent once');
  const failTask = await createTaskFromText(db, 'Retry me');
  const failId = await addTaskReminder(db, failTask, { kind: 'absolute', fireAt: Date.now() - 1000 });
  await setReminderOptions(db, failId, { repeatEverySec: null, channel: 'webhook', target: 'https://down.example' });
  const failFetch = (async () => ({ ok: false }) as Response) as unknown as typeof fetch;
  assert.equal(await deliverDueWebhooks(db, failFetch), 0);
  assert.equal(await deliverDueWebhooks(db, okFetch), 1, 'failed sends are retried');
  assert.equal(buildWebhookPayload({ task_id: 't', title: 'X', checklist_title: 'Y', due_at: null }, 0).title, 'Y');
  console.log('✓ persistent reminders (re-fire, acknowledge) + webhook delivery (once, retry, URL rules)');

  // ── Sync outbox (triggers) ────────────────────────────────────────────────
  const before0 = await pendingChangeCount(db);
  const syncTask = await createTaskFromText(db, 'Outbox probe #sync');
  await updateTask(db, syncTask, { priority: 2 });
  await updateTask(db, syncTask, { priority: 3 });
  const batch = await readOutboxBatch(db, 10000);
  const entries = batch.filter((b) => b.table === 'tasks' && b.entityId === syncTask);
  assert.equal(entries.length, 1, 'one pending entry per record (coalesced)');
  assert.equal(entries[0].op, 'upsert');
  assert.equal((entries[0].row as { priority: number }).priority, 3, 'snapshot is the current row');
  assert.ok(
    batch.some((b) => b.table === 'task_tags' && b.entityId.startsWith(`${syncTask}:`)),
    'composite keys tracked',
  );
  assert.ok((await pendingChangeCount(db)) > before0);
  await markSynced(
    db,
    batch.map((b) => b.seq),
  );
  assert.equal(await pendingChangeCount(db), 0);
  raw.prepare('DELETE FROM tasks WHERE id = ?').run(syncTask);
  const del = (await readOutboxBatch(db)).find((b) => b.entityId === syncTask && b.table === 'tasks');
  assert.equal(del?.op, 'delete');
  assert.equal(del?.row, null);
  console.log('✓ sync outbox: insert/update/delete tracked, coalesced, snapshots, mark synced');

  // ── Backup round-trip ─────────────────────────────────────────────────────
  const backup = await createBackup(db);
  const before = summariseBackup(backup);
  const json = JSON.stringify(backup);
  assert.ok(!/cando\.ai\.key|apiKey/i.test(json), 'no API keys in backups');
  const parsed = parseBackup(json);
  await createTaskFromText(db, 'Created after backup');
  await restoreBackup(db, parsed);
  const after = summariseBackup(await createBackup(db));
  assert.equal(after.tasks, before.tasks);
  assert.equal(after.totalRows, before.totalRows);
  assert.equal((await search(db, 'tomato')).tasks.length, 1, 'FTS index rebuilt after restore');
  assert.throws(() => parseBackup('{"format":"other"}'), /CanDo backup/i);
  raw.exec('PRAGMA foreign_key_check');
  console.log('✓ backup export → restore round-trip', { tasks: after.tasks, rows: after.totalRows });

  // Tags with notes: create, describe, count, rename clash, delete keeps tasks.
  const studyTag = await saveTag(db, null, { name: '#Studying', color: null, description: '  Exams and homework  ' });
  const studyTask = await createTaskFromText(db, 'Revise chapter 4');
  assert.ok(studyTask);
  await addTagToTask(db, studyTask, 'studying');
  const studyDetail = await getTagDetail(db, studyTag);
  assert.equal(studyDetail?.name, 'Studying', 'leading # stripped');
  assert.equal(studyDetail?.description, 'Exams and homework', 'notes trimmed');
  assert.equal(studyDetail?.openCount, 1, 'case-insensitive reuse of the same tag');
  assert.ok(studyDetail?.color, 'colour assigned');
  const clubs = await saveTag(db, null, { name: 'Extracurriculars', color: '#10B981', description: '' });
  await assert.rejects(saveTag(db, clubs, { name: 'STUDYING', color: null, description: '' }), /already exists/);
  await saveTag(db, studyTag, { name: 'Study', color: '#6366F1', description: 'Renamed' });
  assert.ok((await getTagDetails(db)).some((t) => t.name === 'Study' && t.description === 'Renamed'));
  await deleteTag(db, studyTag);
  assert.equal(await getTagDetail(db, studyTag), null);
  assert.ok(await getTask(db, studyTask), 'deleting a tag keeps its tasks');
  // Kova complete / update actions.
  const kTask = await createTaskFromText(db, 'Email the coach');
  assert.ok(kTask);
  const kRef = taskRef(kTask);
  const kParsed = extractActions(
    `Done!\n\`\`\`cando-actions\n{"actions":[{"type":"update","ref":"[${kRef}]","priority":3,"tags":["#clubs"],"notes":"Ask about Saturday"},{"type":"complete","ref":"${kRef}"},{"type":"update","ref":"${kRef}"}]}\n\`\`\``,
  );
  assert.equal(kParsed.actions.length, 2, 'update with no changes is dropped');
  await applyAction(db, kParsed.actions[0]);
  const kAfter = await getTask(db, kTask);
  assert.equal(kAfter?.priority, 3);
  assert.match(kAfter?.notes ?? '', /Ask about Saturday/);
  assert.ok((await getTagDetails(db)).some((t) => t.name === 'clubs' && t.openCount === 1));
  await applyAction(db, kParsed.actions[1]);
  assert.equal((await getTask(db, kTask))?.status, 1, 'complete action marks done');
  await assert.rejects(
    applyAction(db, { type: 'update', ref: 'ffffffff', title: 'x', priority: null, list: null, tags: [], notes: null, reason: null }),
    /no longer exists/,
  );
  console.log('✓ Kova complete / update actions');

  console.log('✓ tags with notes: create, count, clash check, rename, delete keeps tasks');

  // Widget data (rendered natively in the APK; the loaders are plain SQL).
  const progress = await loadProgressData(db);
  assert.equal(progress.week.length, 7);
  assert.ok(progress.week[6].count >= 1, 'today counts tasks completed today');
  assert.equal(progress.doneToday, progress.week[6].count);
  assert.ok(progress.totalToday >= progress.doneToday);
  const focusData = await loadFocusData(db);
  assert.ok(focusData.focusMin >= 0 && focusData.pomodoros >= 0);
  const habitsData = await loadHabitsData(db);
  assert.ok(habitsData.habits.every((h) => typeof h.done === 'boolean' && h.color.startsWith('#')));
  assert.ok((await loadWidgetTasks(db)).tasks.length <= 5);
  console.log('✓ widget data: progress (7-day chart), focus, habits, today', { week: progress.week.map((d) => d.count).join(' ') });

  // Importers: Todoist CSV, TickTick backup, Notion database CSV, Markdown checklist.
  const importRef = new Date(2026, 11, 18, 9, 0);
  const todoist = parseExportFile(
    'Exam prep.csv',
    'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE\n' +
      'section,Maths,,,,,,,,\n' +
      'task,"Revise algebra @school",Chapters 1-3,1,1,,,2026-12-20,en,\n' +
      'task,Do past paper,,4,2,,,every friday,en,\n' +
      'note,"Bring calculator, ruler",,,,,,,,\n' +
      'task,Book tutor,,2,1,,,,,\n',
    importRef,
  );
  assert.equal(todoist?.source, 'todoist');
  assert.equal(todoist?.tasks.length, 2, 'indent 2 nests under the previous task');
  const algebra = todoist?.tasks[0];
  assert.equal(algebra?.title, 'Revise algebra');
  assert.deepEqual(algebra?.tags, ['school', 'Maths'], 'labels and section become tags');
  assert.equal(algebra?.priority, 3, 'Todoist p1 → high');
  assert.equal(algebra?.list, 'Exam prep');
  assert.equal(algebra?.children[0].title, 'Do past paper');
  assert.ok(algebra?.children[0].rrule, 'recurring date keeps a repeat rule');
  assert.match(algebra?.children[0].notes ?? '', /calculator/, 'note rows attach to the previous task');

  const ticktick = parseExportFile(
    'TickTick-backup.csv',
    '"Date: 2026-12-18+0000"\n"Version: 7.1"\n"Status: \n0 Normal\n1 Completed\n2 Archived"\n' +
      '"Folder Name","List Name","Title","Kind","Tags","Content","Is Check list","Start Date","Due Date","Reminder","Repeat","Priority","Status","Created Time","Completed Time","Order","Timezone","Is All Day","Is Floating","Column Name","Column Order","View Mode","taskId","parentId"\n' +
      '"School","Homework","Essay","TEXT","english, writing","Draft first","N","","2026-12-21T17:00:00+0000","","","5","0","2026-12-01T10:00:00+0000","","1","UTC","false","false","","","list","101",""\n' +
      '"School","Homework","Outline","TEXT","","","N","","","","","1","2","2026-12-01T10:00:00+0000","2026-12-02T10:00:00+0000","2","UTC","","false","","","list","102","101"\n' +
      '"","Inbox","Groceries","CHECKLIST","","▫Milk\n▪Bread","Y","","2026-12-19T00:00:00+0000","","RRULE:FREQ=WEEKLY;INTERVAL=1","0","0","2026-12-01T10:00:00+0000","","3","UTC","true","false","","","list","103",""\n',
  );
  assert.equal(ticktick?.source, 'ticktick');
  assert.equal(ticktick?.tasks.length, 2, 'subtask nested under its parent');
  const essay = ticktick?.tasks.find((t) => t.title === 'Essay');
  assert.equal(essay?.priority, 3, 'TickTick 5 → high');
  assert.equal(essay?.folder, 'School');
  assert.deepEqual(essay?.tags, ['english', 'writing']);
  assert.equal(essay?.dueAt, Date.parse('2026-12-21T17:00:00Z'));
  assert.equal(essay?.children[0].done, true, 'archived counts as done');
  const groceries = ticktick?.tasks.find((t) => t.title === 'Groceries');
  assert.deepEqual(groceries?.checklist, ['Milk', 'Bread']);
  assert.equal(groceries?.rrule, 'FREQ=WEEKLY;INTERVAL=1');
  assert.equal(groceries?.isAllDay, true);

  const notion = parseExportFile(
    'Tasks 0123456789abcdef0123456789abcdef_all.csv',
    '\uFEFFName,Status,Due,Priority,Tags,Notes\nRead chapter 5,Done,"December 22, 2026",Low,"reading, school",\nPlan club meeting,Not started,"December 23, 2026 4:30 PM",High,clubs,Ask Sam\n',
    importRef,
  );
  assert.equal(notion?.source, 'notion');
  assert.equal(notion?.tasks[0].list, 'Tasks', 'Notion id suffix stripped from the list name');
  assert.equal(notion?.tasks[0].done, true);
  assert.equal(notion?.tasks[1].dueAt, new Date(2026, 11, 23, 16, 30).getTime());
  assert.equal(notion?.tasks[1].priority, 3);
  assert.equal(notion?.tasks[1].notes, 'Ask Sam');

  const md = parseExportFile('Weekend.md', '# Chores\n- [ ] Clean room tomorrow\n  - [ ] Vacuum\n- [x] Laundry\nJust text\n', importRef);
  assert.equal(md?.source, 'markdown');
  assert.equal(md?.tasks.length, 2);
  assert.equal(md?.tasks[0].children[0].title, 'Vacuum');
  assert.deepEqual(md?.tasks[0].tags, ['Chores']);
  assert.ok(md?.tasks[0].dueAt !== null, 'natural-language dates in checklist items');

  const all = readExport([
    { name: 'export/Exam prep.csv', text: 'TYPE,CONTENT,PRIORITY,INDENT,DATE\ntask,Imported A,1,1,\n' },
    { name: '__MACOSX/._junk.csv', text: 'x' },
    { name: 'export/image.png', text: '' },
  ]);
  assert.equal(all.files, 1);
  const imported = await applyImport(db, [...(ticktick?.tasks ?? []), ...(notion?.tasks ?? [])], { includeCompleted: false });
  assert.equal(imported.tasks, countImported([...(ticktick?.tasks ?? []), ...(notion?.tasks ?? [])].filter((t) => !t.done)) - 1, 'done subtasks skipped too');
  assert.ok(imported.lists >= 2, 'lists created by name');
  const essayRow = await db.getFirstAsync<{ id: string; list_id: string }>("SELECT id, list_id FROM tasks WHERE title = 'Essay'");
  assert.ok(essayRow);
  const homework = await db.getFirstAsync<{ name: string; folder: string | null }>(
    'SELECT l.name, f.name AS folder FROM lists l LEFT JOIN folders f ON f.id = l.folder_id WHERE l.id = ?',
    essayRow.list_id,
  );
  assert.deepEqual({ ...homework }, { name: 'Homework', folder: 'School' }, 'TickTick folder → CanDo folder');
  const withDone = await applyImport(db, notion?.tasks ?? [], { includeCompleted: true });
  assert.equal(withDone.tasks, 2);
  assert.equal(withDone.lists, 0, 'existing list reused');
  raw.exec('PRAGMA foreign_key_check');
  console.log('✓ import: Todoist CSV, TickTick backup, Notion CSV, Markdown, zip entries, lists/folders created');

  // Shared text → task draft.
  const email = draftFromShared(['Subject: Field trip form due Friday\nFrom: Ms. Lee <lee@school.org>\n\nPlease sign and return. https://school.org/forms/42']);
  assert.equal(email.title, 'Field trip form due Friday');
  assert.equal(email.link, 'https://school.org/forms/42');
  assert.match(email.notes, /sign and return/);
  const plain = draftFromShared(['Call the dentist']);
  assert.deepEqual(plain, { title: 'Call the dentist', notes: '', link: null });
  const bareLink = draftFromShared(['https://www.example.com/article?id=1']);
  assert.equal(bareLink.title, 'Read example.com');
  const long = draftFromShared(['x'.repeat(300)]);
  assert.ok(long.title.length <= 120);
  console.log('✓ share to CanDo: email subject, links, plain text, long text');

  // Google Calendar events → stored events.
  const gEvents = parseGoogleEvents([
    { id: 'a', summary: 'Exam', start: { dateTime: '2026-12-21T09:00:00Z' }, end: { dateTime: '2026-12-21T11:00:00Z' } },
    { id: 'b', summary: 'Trip', start: { date: '2026-12-24' }, end: { date: '2026-12-27' } },
    { id: 'c', start: { date: '2026-12-30' }, end: { date: '2026-12-31' } },
    { id: 'd', status: 'cancelled', start: { date: '2026-12-30' } },
  ]);
  assert.equal(gEvents.length, 3, 'cancelled skipped');
  assert.equal(gEvents[0].startAt, Date.parse('2026-12-21T09:00:00Z'));
  assert.equal(gEvents[1].isAllDay, true);
  assert.equal(gEvents[1].endAt, new Date(2026, 11, 26).getTime(), 'exclusive end date → last day');
  assert.equal(gEvents[2].endAt, null, 'one-day event has no end');
  assert.equal(gEvents[2].title, '(No title)');
  console.log('✓ Google Calendar events: timed, multi-day all-day, untitled, cancelled');

  // Sync: two devices converge through snapshots.
  const rawB = new DatabaseSync(':memory:');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dbB = new NodeDb(rawB) as any;
  await migrateDbIfNeeded(dbB);
  const syncList = await createList(db, { name: 'Synced list', color: '#123456', folderId: null });
  const parentTask = await createTaskFromText(db, 'Sync parent #synced', { listId: syncList });
  const childTask = await createTaskFromText(db, 'Sync child', { listId: syncList, parentId: parentTask ?? undefined });
  assert.ok(parentTask && childTask);
  // Put the child before its parent in the file to prove foreign keys are checked at commit.
  const snapA = await buildSnapshot(db, 'device-a');
  snapA.tables.tasks = [...(snapA.tables.tasks ?? [])].sort((x, y) => (x.id === childTask ? -1 : y.id === childTask ? 1 : 0));
  const first = await mergeSnapshots(dbB, [parseSnapshot(JSON.stringify(snapA))]);
  assert.ok(first.added > 10, 'B receives everything');
  assert.equal((await getTask(dbB, childTask))?.parentId, parentTask);
  const bTags = await dbB.getFirstAsync("SELECT COUNT(*) AS n FROM task_tags tt JOIN tags t ON t.id = tt.tag_id WHERE t.name = 'synced'");
  assert.equal(bTags.n, 1, 'task tags come across');
  assert.equal((await dbB.getFirstAsync('SELECT COUNT(*) AS n FROM sync_outbox WHERE synced_at IS NULL')).n, 0, 'merge does not echo back');
  // Merging again changes nothing.
  const again = await mergeSnapshots(dbB, [snapA]);
  assert.deepEqual(again, { added: 0, updated: 0, deleted: 0 });

  // B edits the title later; A deletes the child. Both directions converge.
  await new Promise((r) => setTimeout(r, 5));
  await updateTask(dbB, parentTask, { title: 'Sync parent (edited on B)' });
  await trashTask(db, childTask);
  await purgeTask(db, childTask);
  const snapB = await buildSnapshot(dbB, 'device-b');
  const snapA2 = await buildSnapshot(db, 'device-a');
  const toA = await mergeSnapshots(db, [snapB]);
  const toB = await mergeSnapshots(dbB, [snapA2]);
  assert.equal((await getTask(db, parentTask))?.title, 'Sync parent (edited on B)', 'newer edit wins on A');
  assert.equal((await getTask(dbB, parentTask))?.title, 'Sync parent (edited on B)', 'older copy does not overwrite B');
  assert.equal(await getTask(dbB, childTask), null, 'deletion reaches B');
  assert.equal(await getTask(db, childTask), null, 'B does not resurrect the deleted child on A');
  assert.ok(toA.updated >= 1 && toB.deleted >= 1);
  rawB.exec('PRAGMA foreign_key_check');
  console.log('✓ sync snapshots: full copy, out-of-order parents, newer edit wins, deletions, no echo');

  // Accounts: end-to-end encryption and two devices syncing through a fake Supabase server.
  const keysA = await deriveKeys(' Me@Example.com ', 'correct horse', 1000);
  const keysA2 = await deriveKeys('me@example.com', 'correct horse', 1000);
  const keysWrong = await deriveKeys('me@example.com', 'wrong horse', 1000);
  assert.equal(keysA.authSecret, keysA2.authSecret, 'email is normalised');
  assert.notEqual(keysA.authSecret, keysWrong.authSecret);
  assert.ok(!keysA.authSecret.includes('horse') && keysA.authSecret.length === 64, 'server gets a derived secret, not the password');
  const dataKey = new Uint8Array(32).fill(7);
  const wrapped = wrapKey(keysA.kek, dataKey, 'k1');
  assert.deepEqual([...unwrapKey(keysA.kek, wrapped, 'k1')], [...dataKey]);
  assert.throws(() => unwrapKey(keysWrong.kek, wrapped, 'k1'), 'wrong password cannot unwrap');
  const sealed = sealText(dataKey, '{"hello":"world"}', 'u:d');
  assert.ok(!sealed.includes('hello'), 'ciphertext hides the content');
  assert.equal(openText(dataKey, sealed, 'u:d'), '{"hello":"world"}');
  assert.throws(() => openText(dataKey, sealed, 'u:other'), 'copy is bound to its device');

  // Fake Supabase: auth endpoints + PostgREST for sync_keys / sync_files, scoped to the signed-in user.
  const fake = {
    users: new Map<string, { id: string; pw: string }>(),
    keys: new Map<string, { key_id: string; wrapped_key: string }>(),
    files: new Map<string, Record<string, string>>(),
    clock: 0,
    requests: [] as string[],
  };
  const fakeFetch = (async (input: string, init: { method?: string; headers: Record<string, string>; body?: string }) => {
    const u = new URL(input);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    fake.requests.push(`${method} ${u.pathname} ${init.body ?? ''}`);
    const json = (status: number, data: unknown) =>
      ({ ok: status < 300, status, json: async () => data, text: async () => (data === null ? '' : JSON.stringify(data)) }) as Response;
    const token = (id: string) => ({
      access_token: `at-${id}`,
      refresh_token: `rt-${id}`,
      expires_in: 3600,
      user: { id, email: [...fake.users].find(([, v]) => v.id === id)?.[0] },
    });
    if (u.pathname === '/auth/v1/signup') {
      if (fake.users.has(body.email)) return json(422, { error_code: 'user_already_exists', msg: 'exists' });
      fake.users.set(body.email, { id: `user-${fake.users.size + 1}`, pw: body.password });
      return json(200, token(fake.users.get(body.email)!.id));
    }
    if (u.pathname === '/auth/v1/token') {
      const user = fake.users.get(body.email);
      if (!user || user.pw !== body.password) return json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return json(200, token(user.id));
    }
    const uid = (init.headers.Authorization ?? '').replace('Bearer at-', '');
    if (!uid.startsWith('user-')) return json(401, { message: 'JWT expired' });
    if (u.pathname === '/auth/v1/user' && method === 'PUT') {
      for (const v of fake.users.values()) if (v.id === uid) v.pw = body.password;
      return json(200, {});
    }
    if (u.pathname === '/rest/v1/sync_keys') {
      if (method === 'GET') return json(200, fake.keys.has(uid) ? [fake.keys.get(uid)] : []);
      fake.keys.set(uid, { key_id: body.key_id ?? fake.keys.get(uid)?.key_id, wrapped_key: body.wrapped_key });
      return json(201, null);
    }
    if (u.pathname === '/rest/v1/sync_files') {
      const mine = [...fake.files.values()].filter((f) => f.user_id === uid);
      if (method === 'DELETE') {
        for (const f of mine) fake.files.delete(`${uid}/${f.device_id}`);
        return json(204, null);
      }
      if (method === 'POST') {
        assert.equal(body.user_id, uid);
        fake.files.set(`${uid}/${body.device_id}`, { ...body, updated_at: `t${++fake.clock}` });
        return json(201, null);
      }
      const dev = u.searchParams.get('device_id')?.replace(/^eq\./, '');
      const cols = (u.searchParams.get('select') ?? '').split(',');
      return json(
        200,
        mine.filter((f) => !dev || f.device_id === dev).map((f) => Object.fromEntries(cols.map((c) => [c, f[c]]))),
      );
    }
    return json(404, { message: 'not found' });
  }) as unknown as typeof fetch;
  const memStore = () => {
    let saved: Session | null = null;
    return { load: async () => saved, save: async (x: Session | null) => void (saved = x) };
  };
  const clientA = createSupabaseClient({ url: 'https://fake.supabase.co', anonKey: 'anon-key-xxxxxxxxxxxxxxxx', store: memStore(), fetchFn: fakeFetch });
  const clientB = createSupabaseClient({ url: 'https://fake.supabase.co', anonKey: 'anon-key-xxxxxxxxxxxxxxxx', store: memStore(), fetchFn: fakeFetch });
  const sessA = await clientA.signUp('me@example.com', keysA.authSecret, 'cando://account');
  assert.ok(sessA);
  await assert.rejects(clientB.signIn('me@example.com', keysWrong.authSecret), (e: AccountError) => e.message === 'Wrong email or password.');
  const sessB = await clientB.signIn('me@example.com', keysA2.authSecret);
  const dkA = await unlockDataKey(clientA, keysA.kek, sessA.userId);
  const dkB = await unlockDataKey(clientB, keysA2.kek, sessB.userId);
  assert.deepEqual([...dkA.key], [...dkB.key], 'both devices unlock the same data key');

  const rawC = new DatabaseSync(':memory:');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dbC = new NodeDb(rawC) as any;
  await migrateDbIfNeeded(dbC);
  const cloudTask = await createTaskFromText(db, 'Cloud synced task');
  assert.ok(cloudTask);
  const upA = await runCloudSync(db, { client: clientA, userId: sessA.userId, deviceId: 'phone', dataKey: dkA, seen: {} });
  assert.equal(upA.pushed, true);
  assert.ok(![...fake.files.values()].some((f) => f.data.includes('Cloud synced task')), 'server never sees task text');
  const downC = await runCloudSync(dbC, { client: clientB, userId: sessB.userId, deviceId: 'tablet', dataKey: dkB, seen: {} });
  assert.ok(downC.added > 5 && downC.devices === 2);
  assert.equal((await getTask(dbC, cloudTask))?.title, 'Cloud synced task', 'tablet receives the task');
  await new Promise((r) => setTimeout(r, 5));
  await updateTask(dbC, cloudTask, { title: 'Edited on tablet' });
  const upC = await runCloudSync(dbC, { client: clientB, userId: sessB.userId, deviceId: 'tablet', dataKey: dkB, seen: downC.seen });
  assert.equal(upC.pushed, true);
  const backA = await runCloudSync(db, { client: clientA, userId: sessA.userId, deviceId: 'phone', dataKey: dkA, seen: upA.seen });
  assert.equal((await getTask(db, cloudTask))?.title, 'Edited on tablet', 'phone receives the edit');
  const quiet = await runCloudSync(db, { client: clientA, userId: sessA.userId, deviceId: 'phone', dataKey: dkA, seen: backA.seen });
  assert.deepEqual([quiet.added, quiet.updated, quiet.deleted, quiet.pushed], [0, 0, 0, false], 'nothing to do when up to date');

  // Forgotten password on the tablet: new key, old copies gone, the phone is told to sign in again.
  const fresh = await replaceDataKey(clientB, (await deriveKeys('me@example.com', 'new horse', 1000)).kek, sessB.userId);
  assert.notEqual(fresh.keyId, dkA.keyId);
  assert.equal([...fake.files.values()].length, 0, 'old encrypted copies deleted');
  await assert.rejects(
    runCloudSync(db, { client: clientA, userId: sessA.userId, deviceId: 'phone', dataKey: dkA, seen: {} }),
    (e: AccountError) => e.code === 'key_changed',
  );
  console.log('✓ accounts: derived secrets, wrapped key, encrypted copies, two devices via fake Supabase, password reset');

  console.log('\nAll feature checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
