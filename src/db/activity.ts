import { newId, now, type SQLiteDatabase } from './database';

export type ActivityEntityType =
  | 'task'
  | 'list'
  | 'folder'
  | 'tag'
  | 'checklist'
  | 'habit'
  | 'template'
  | 'smart_list'
  | 'matrix_view'
  | 'countdown';

export type ActivityAction =
  | 'create'
  | 'update'
  | 'move'
  | 'complete'
  | 'uncomplete'
  | 'delete'
  | 'restore'
  | 'purge';

/** Appends an audit-trail row. Call inside the same transaction as the change it describes. */
export async function logActivity(
  db: SQLiteDatabase,
  entityType: ActivityEntityType,
  entityId: string,
  action: ActivityAction,
  payload?: Record<string, unknown>,
): Promise<void> {
  await db.runAsync(
    'INSERT INTO activity_log (id, entity_type, entity_id, action, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    newId(),
    entityType,
    entityId,
    action,
    payload ? JSON.stringify(payload) : null,
    now(),
  );
}
