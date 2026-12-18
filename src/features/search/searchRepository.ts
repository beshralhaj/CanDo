import { isFullTextSearchAvailable, type SQLiteDatabase } from '@/db/database';
import { queryTaskItems } from '@/features/tasks/taskRepository';
import type { TaskListItem } from '@/features/tasks/types';

export interface SearchResults {
  tasks: TaskListItem[];
  /** Task id → highlighted snippet from notes ("…[match]…"). */
  snippets: Record<string, string>;
  comments: { taskId: string; taskTitle: string; snippet: string }[];
  lists: { id: string; name: string; color: string | null }[];
  habits: { id: string; name: string }[];
  usedFullText: boolean;
}

/** Turns free text into a safe FTS5 prefix query: every word must match (AND), as a prefix. */
export function toFtsQuery(input: string): string | null {
  const words = input
    .toLowerCase()
    .replace(/["*^():{}[\]\-+]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && !['and', 'or', 'not', 'near'].includes(w));
  if (words.length === 0) return null;
  return words.map((w) => `"${w}"*`).join(' ');
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * Instant search across tasks (title + notes), comments, tags, lists and habits.
 * Uses SQLite FTS5 when available (ranked, prefix matching), LIKE otherwise.
 */
export async function search(db: SQLiteDatabase, input: string, limit = 50): Promise<SearchResults> {
  const text = input.trim();
  const empty: SearchResults = { tasks: [], snippets: {}, comments: [], lists: [], habits: [], usedFullText: false };
  if (!text) return empty;
  const like = `%${escapeLike(text)}%`;
  const tagName = text.replace(/^#/, '');
  const fts = isFullTextSearchAvailable() ? toFtsQuery(text) : null;

  let tasks: TaskListItem[] = [];
  const snippets: Record<string, string> = {};
  let comments: SearchResults['comments'] = [];

  if (fts) {
    const hits = await db.getAllAsync<{ id: string; snip: string }>(
      `SELECT t.id, snippet(tasks_fts, 1, '[', ']', '…', 12) AS snip
         FROM tasks_fts JOIN tasks t ON t.rowid = tasks_fts.rowid
        WHERE tasks_fts MATCH ? AND t.deleted_at IS NULL
        ORDER BY bm25(tasks_fts, 3.0, 1.0) LIMIT ?`,
      fts,
      limit,
    );
    const rank = new Map(hits.map((h, i) => [h.id, i]));
    for (const h of hits) if (h.snip.includes('[')) snippets[h.id] = h.snip;
    if (hits.length > 0) {
      tasks = await queryTaskItems(db, `t.id IN (${hits.map(() => '?').join(',')})`, hits.map((h) => h.id));
      tasks.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    }
    comments = await db.getAllAsync<{ taskId: string; taskTitle: string; snippet: string }>(
      `SELECT t.id AS taskId, t.title AS taskTitle, snippet(comments_fts, 0, '[', ']', '…', 12) AS snippet
         FROM comments_fts JOIN comments c ON c.rowid = comments_fts.rowid JOIN tasks t ON t.id = c.task_id
        WHERE comments_fts MATCH ? AND t.deleted_at IS NULL LIMIT 20`,
      fts,
    );
  } else {
    tasks = await queryTaskItems(
      db,
      "t.deleted_at IS NULL AND (t.title LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\')",
      [like, like],
      't.status, t.updated_at DESC',
      limit,
    );
    comments = await db.getAllAsync<{ taskId: string; taskTitle: string; snippet: string }>(
      `SELECT t.id AS taskId, t.title AS taskTitle, c.body AS snippet FROM comments c JOIN tasks t ON t.id = c.task_id
        WHERE c.body LIKE ? ESCAPE '\\' AND t.deleted_at IS NULL LIMIT 20`,
      like,
    );
  }

  // Tag matches (#work or work) add tasks that carry the tag.
  const tagged = await queryTaskItems(
    db,
    `t.deleted_at IS NULL AND EXISTS (SELECT 1 FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id
       WHERE tt.task_id = t.id AND tg.name LIKE ? ESCAPE '\\')`,
    [`${escapeLike(tagName)}%`],
    't.status, t.updated_at DESC',
    limit,
  );
  const seen = new Set(tasks.map((t) => t.id));
  for (const t of tagged) if (!seen.has(t.id)) tasks.push(t);

  const lists = await db.getAllAsync<{ id: string; name: string; color: string | null }>(
    "SELECT id, name, color FROM lists WHERE deleted_at IS NULL AND name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 10",
    like,
  );
  const habits = await db.getAllAsync<{ id: string; name: string }>(
    "SELECT id, name FROM habits WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 10",
    like,
  );
  // Open tasks first, then completed.
  tasks.sort((a, b) => a.status - b.status);
  return { tasks: tasks.slice(0, limit), snippets, comments, lists, habits, usedFullText: fts !== null };
}
