/**
 * Performance pass: seeds 50,000 tasks (plus tags, checklists, reminders, completed history)
 * and times the queries every screen runs. Fails if any exceeds its budget.
 * Usage: npm run check:perf
 */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { addDays, startOfDay } from 'date-fns';

import { migrateDbIfNeeded, newId } from '../src/db/database';
import { getBoard } from '../src/features/board/boardRepository';
import { getDayCounts, getTasksInRange } from '../src/features/calendar/calendarRepository';
import { getPendingNotifications } from '../src/features/reminders/reminderRepository';
import { search } from '../src/features/search/searchRepository';
import { DEFAULT_RULES, getCustomSmartListCounts, getCustomSmartLists, saveCustomSmartList } from '../src/features/smartlists/customSmartLists';
import { readOutboxBatch } from '../src/features/sync/outbox';
import { SMART_LIST_KEYS } from '../src/features/tasks/smartLists';
import { getSmartListCounts, getSmartListTasks, getTasksForList } from '../src/features/tasks/taskRepository';
import { getWeeklyStats, weekRange } from '../src/features/stats/statsRepository';

import { NodeDb } from './node-db';

const N = 50_000;
const LISTS = 40;
const WORDS = ['call', 'email', 'review', 'essay', 'groceries', 'gym', 'report', 'invoice', 'plan', 'meeting', 'tomato', 'design', 'draft', 'budget', 'trip'];

async function time<T>(label: string, budgetMs: number, fn: () => Promise<T>): Promise<T> {
  await fn(); // warm the statement cache like a real second render
  const t0 = performance.now();
  const out = await fn();
  const ms = performance.now() - t0;
  console.log(`${ms <= budgetMs ? '✓' : '✗'} ${label.padEnd(34)} ${ms.toFixed(1).padStart(7)} ms  (budget ${budgetMs})`);
  assert.ok(ms <= budgetMs, `${label} took ${ms.toFixed(1)} ms`);
  return out;
}

async function main() {
  const raw = new DatabaseSync(':memory:');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = new NodeDb(raw) as any;
  await migrateDbIfNeeded(db);

  const t0 = performance.now();
  const now = Date.now();
  const today = startOfDay(new Date()).getTime();
  raw.exec('BEGIN');
  const lists: string[] = ['inbox'];
  const insList = raw.prepare('INSERT INTO lists (id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < LISTS; i += 1) {
    const id = newId();
    lists.push(id);
    insList.run(id, `List ${i}`, i, now, now);
  }
  const tags: string[] = [];
  const insTag = raw.prepare('INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)');
  for (let i = 0; i < 30; i += 1) {
    const id = newId();
    tags.push(id);
    insTag.run(id, `tag${i}`, now);
  }
  const insTask = raw.prepare(
    `INSERT INTO tasks (id, list_id, title, notes, priority, status, due_at, is_all_day, sort_order, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insTT = raw.prepare('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)');
  const insCk = raw.prepare('INSERT INTO checklist_items (id, task_id, title, sort_order, is_done, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insRem = raw.prepare("INSERT INTO reminders (id, task_id, trigger_type, offset_min, created_at) VALUES (?, ?, 'relative', -10, ?)");
  let rnd = 42;
  const rand = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < N; i += 1) {
    const id = newId();
    const done = rand() < 0.6;
    const due = rand() < 0.7 ? today + Math.floor((rand() - 0.4) * 120) * 86400000 + (rand() < 0.5 ? 0 : 9 * 3600000) : null;
    const title = `${WORDS[i % WORDS.length]} ${WORDS[(i * 7) % WORDS.length]} #${i}`;
    insTask.run(
      id,
      lists[i % lists.length],
      title,
      i % 5 === 0 ? `notes about ${WORDS[(i * 3) % WORDS.length]}` : '',
      i % 4,
      done ? 1 : 0,
      due,
      due !== null && due % 86400000 === today % 86400000 ? 1 : 0,
      i,
      done ? now - Math.floor(rand() * 365) * 86400000 : null,
      now - i * 1000,
      now - i * 1000,
    );
    if (i % 3 === 0) insTT.run(id, tags[i % tags.length]);
    if (i % 10 === 0) insCk.run(newId(), id, 'step', 0, 0, now, now);
    if (!done && due !== null && i % 6 === 0) insRem.run(newId(), id, now);
  }
  raw.exec('COMMIT');
  raw.exec("INSERT INTO tasks_fts(tasks_fts) VALUES ('rebuild')");
  const perDay = (raw.prepare('SELECT COUNT(*) AS n FROM tasks WHERE due_at IS NOT NULL').get() as { n: number }).n / 120;
  console.log(`seeded ${N.toLocaleString()} tasks (~${Math.round(perDay)} dated tasks per day — far denser than real use) in ${((performance.now() - t0) / 1000).toFixed(1)} s\n`);

  const RANGE_IDS_SQL = `SELECT id FROM tasks WHERE deleted_at IS NULL AND due_at >= ? AND due_at < ?
    UNION SELECT id FROM tasks WHERE start_at IS NOT NULL AND deleted_at IS NULL AND start_at < ? AND COALESCE(due_at, start_at) >= ?`;
  for (const pass of [1, 2]) {
    if (pass === 2) {
      // What the app does 5 s after launch (optimizeDb): planner statistics now exist.
      raw.exec('PRAGMA analysis_limit = 400; PRAGMA optimize = 0x10002; ANALYZE;');
    }
    console.log(pass === 1 ? '— without planner statistics (fresh install)' : '\n— with planner statistics (after PRAGMA optimize)');
    await time('smart list counts (sidebar)', 120, () => getSmartListCounts(db, SMART_LIST_KEYS, new Date()));
    await time('Today list', 80, () => getSmartListTasks(db, 'today', new Date()));
    await time('Next 7 days', 120, () => getSmartListTasks(db, 'next7', new Date()));
    await time('High priority (12k open)', 400, () => getSmartListTasks(db, 'high', new Date()));
    await time('Completed (30k)', 400, () => getSmartListTasks(db, 'completed', new Date()));
    await time('one user list (1.2k tasks)', 60, () => getTasksForList(db, lists[3], { includeCompleted: false }));
    await time('board by priority', 60, () => getBoard(db, lists[3], 'priority'));
    await time('calendar month range (~12k rows)', 250, () =>
      getTasksInRange(db, addDays(new Date(today), -7).getTime(), addDays(new Date(today), 35).getTime(), true),
    );
    await time('calendar year (day counts)', 250, () => getDayCounts(db, addDays(new Date(today), -180).getTime(), addDays(new Date(today), 185).getTime()));
    await time('full-text search', 80, () => search(db, 'tomato budget'));
    await time('notification schedule', 250, () => getPendingNotifications(db, { from: Date.now(), defaultReminderMin: 15, limit: 40 }));
    const w = weekRange(new Date(), 1);
    await time('weekly stats', 120, () => getWeeklyStats(db, w.from, w.to));
    if (pass === 1)
      await saveCustomSmartList(db, null, { name: 'High priority', icon: 'flash', color: '#E5484D', rules: { ...DEFAULT_RULES, priorities: [3] } });
    await time('custom smart list counts', 400, async () => getCustomSmartListCounts(db, await getCustomSmartLists(db)));
    await time('sync outbox batch (200)', 60, () => readOutboxBatch(db, 200));

    const plan = (sql: string, params: number[] = []) =>
      (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((r) => r.detail).join(' | ');
    const listPlan = plan(`SELECT id FROM tasks t WHERE t.list_id = 'x' AND t.parent_id IS NULL AND t.deleted_at IS NULL AND t.status = 0`);
    assert.match(listPlan, /USING INDEX/, `list query uses an index: ${listPlan}`);
    const duePlan = plan(`SELECT id FROM tasks t WHERE t.deleted_at IS NULL AND t.due_at >= 1 AND t.due_at < 2`);
    assert.match(duePlan, /idx_tasks_due/, `range query uses idx_tasks_due: ${duePlan}`);
    const calPlan = plan(`SELECT id FROM tasks t WHERE t.id IN (${RANGE_IDS_SQL}) AND t.status IN (0, 1)`, [1, 2, 2, 1]);
    assert.doesNotMatch(calPlan, /(^|\| )SCAN t( |$)/, `calendar range avoids a full scan: ${calPlan}`);
    const childPlan = plan(`SELECT COUNT(*) FROM tasks c WHERE c.parent_id = 'x' AND c.deleted_at IS NULL`);
    assert.match(childPlan, /idx_tasks_children/, `subtask counts use idx_tasks_children: ${childPlan}`);
    console.log('✓ query plans use indexes');
  }
  console.log('\nPerformance checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
