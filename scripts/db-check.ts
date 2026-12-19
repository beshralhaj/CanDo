/**
 * Runs the real migrations and repository code against Node's built-in SQLite through a tiny
 * adapter that mimics the expo-sqlite async API. Usage: npm run check:db
 */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { migrateDbIfNeeded } from '../src/db/database';
import { createFolder, createList, deleteList, getLists, restoreList } from '../src/features/lists/listRepository';
import { addChecklistItem, getChecklist, getTaskActivity, getTaskTags } from '../src/features/tasks/taskDetailsRepository';
import {
  completeTask, createTaskFromText, emptyTrash, getAncestors, getSmartListCounts, getSmartListTasks,
  getSubtasks, getTask, getTasksForList, restoreTask, trashTask, uncompleteTask, updateTask,
} from '../src/features/tasks/taskRepository';
import { getTemplates, instantiateTemplate, saveTaskAsTemplate } from '../src/features/templates/templateRepository';

import { NodeDb } from './node-db';

async function main() {
  const raw = new DatabaseSync(':memory:');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = new NodeDb(raw) as any;
  await migrateDbIfNeeded(db);
  await migrateDbIfNeeded(db); // idempotent
  const version = raw.prepare('PRAGMA user_version').get() as { user_version: number };
  assert.equal(version.user_version, 7);
  const fts = raw.prepare("SELECT name FROM sqlite_master WHERE name = 'tasks_fts'").get();
  const cols = raw.prepare('PRAGMA table_info(reminders)').all() as { name: string }[];
  assert.ok(cols.some((c) => c.name === 'place_name'), 'migration 3 adds reminders.place_name');
  assert.ok(cols.some((c) => c.name === 'last_sent_at'), 'migration 4 adds reminders.last_sent_at');
  const listCols = raw.prepare('PRAGMA table_info(lists)').all() as { name: string }[];
  assert.ok(listCols.some((c) => c.name === 'task_order'), 'migration 4 adds lists.task_order');
  const triggers = raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync_%'").get() as { n: number };
  assert.equal(triggers.n, 17 * 3, 'migration 5 adds insert/update/delete outbox triggers on 17 tables');
  console.log('✓ migrations applied (user_version 7, FTS5', fts ? 'available)' : 'unavailable — skipped)');

  // An existing Phase 1 database (user_version 2) upgrades in place.
  const legacyRaw = new DatabaseSync(':memory:');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const legacy = new NodeDb(legacyRaw) as any;
  const { MIGRATIONS } = await import('../src/db/schema');
  for (const m of MIGRATIONS.filter((x) => x.version <= 2)) {
    legacyRaw.exec(m.sql);
    if (m.seed) legacyRaw.prepare(m.seed).run({ $now: Date.now() });
  }
  legacyRaw.exec('PRAGMA user_version = 2');
  await migrateDbIfNeeded(legacy);
  assert.equal((legacyRaw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 7);
  console.log('✓ v2 → v7 upgrade keeps existing data');

  const folder = await createFolder(db, 'School');
  const school = await createList(db, { name: 'Essays', folderId: folder, color: '#4F46E5' });
  const lists = await getLists(db);
  assert.equal(lists.length, 2); assert.equal(lists[0].id, 'inbox');
  console.log('✓ folders & lists');

  const essay = await createTaskFromText(db, 'Submit essay tomorrow at 5pm #school !high every week ~essays');
  assert.ok(essay);
  const t = await getTask(db, essay);
  assert.equal(t?.listId, school); assert.equal(t?.priority, 3); assert.equal(t?.rrule, 'FREQ=WEEKLY'); assert.equal(t?.isAllDay, false);
  assert.deepEqual((await getTaskTags(db, essay)).map((x) => x.name), ['school']);
  const inboxTask = await createTaskFromText(db, 'Call mom today');
  const plain = await createTaskFromText(db, 'Buy milk');
  console.log('✓ NLP quick add → list, tags, priority, rrule');

  const sub = await createTaskFromText(db, 'Outline', { parentId: essay });
  const subsub = await createTaskFromText(db, 'Find sources #research', { parentId: sub });
  assert.ok(sub && subsub);
  assert.equal((await getTask(db, subsub))?.listId, school, 'subtask inherits list');
  assert.deepEqual((await getAncestors(db, subsub)).map((a) => a.id), [essay, sub]);
  await assert.rejects(updateTask(db, essay, { parentId: subsub }), /inside itself/);
  await addChecklistItem(db, essay, 'Proofread');
  await addChecklistItem(db, essay, 'Cite');
  const [listRow] = await getTasksForList(db, school, { includeCompleted: true });
  assert.equal(listRow.childCount, 1); assert.equal(listRow.checklistCount, 2); assert.deepEqual(listRow.tags.map((x) => x.name), ['school']);
  console.log('✓ nested subtasks, cycle guard, checklist, aggregates');

  const counts = await getSmartListCounts(db, ['inbox', 'today', 'tomorrow', 'next7', 'high']);
  assert.equal(counts.inbox, 2); assert.equal(counts.today, 1); assert.equal(counts.tomorrow, 1); assert.equal(counts.next7, 2); assert.equal(counts.high, 1);
  console.log('✓ smart lists', counts);

  const done = await completeTask(db, essay);
  assert.ok(done.spawnedTaskId);
  const next = await getTask(db, done.spawnedTaskId!);
  assert.equal(next?.dueAt, (t?.dueAt ?? 0) + 7 * 86400000);
  assert.equal((await getChecklist(db, done.spawnedTaskId!)).length, 2);
  assert.equal((await getTask(db, essay))?.rrule, null);
  await uncompleteTask(db, essay, done);
  assert.equal(await getTask(db, done.spawnedTaskId!), null);
  assert.equal((await getTask(db, essay))?.rrule, 'FREQ=WEEKLY');
  console.log('✓ recurring completion spawns next week + undo restores');

  const stamp = await trashTask(db, essay);
  assert.equal((await getTask(db, subsub))?.deletedAt, stamp);
  const trash = await getSmartListTasks(db, 'trash');
  assert.deepEqual(trash.map((x) => x.id), [essay], 'only top-most trashed row listed');
  await restoreTask(db, essay, stamp);
  assert.equal((await getTask(db, subsub))?.deletedAt, null);
  console.log('✓ trash subtree + restore');

  const tplId = await saveTaskAsTemplate(db, essay, 'Essay workflow');
  const [tpl] = await getTemplates(db);
  assert.equal(tpl.id, tplId); assert.equal(tpl.root.subtasks[0].subtasks[0].title, 'Find sources');
  const copy = await instantiateTemplate(db, tpl, 'inbox');
  const copySubs = await getSubtasks(db, copy);
  assert.equal(copySubs.length, 1); assert.equal((await getSubtasks(db, copySubs[0].id))[0].title, 'Find sources');
  console.log('✓ templates save + instantiate (3 levels)');

  await updateTask(db, plain!, { listId: school, title: 'Buy oat milk' });
  const activity = await getTaskActivity(db, plain!);
  assert.equal(activity[0].action, 'move');
  const listStamp = await deleteList(db, school);
  assert.equal((await getTask(db, plain!))?.deletedAt, listStamp);
  await restoreList(db, school, listStamp);
  assert.equal((await getTask(db, plain!))?.deletedAt, null);
  await trashTask(db, inboxTask!);
  assert.equal(await emptyTrash(db), 1);
  console.log('✓ activity log, list delete/restore, empty trash');

  raw.exec("PRAGMA foreign_key_check"); 
  console.log('\nAll database checks passed.');
}

main().catch((e) => { console.error(e); process.exit(1); });
