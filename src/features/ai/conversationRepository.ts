import { newId, now, type SQLiteDatabase } from '@/db/database';

import type { AiProviderId } from './providers';

export interface Conversation {
  id: string;
  title: string;
  provider: AiProviderId | 'local';
  model: string | null;
  updatedAt: number;
  messageCount: number;
}

export interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export async function getConversations(db: SQLiteDatabase): Promise<Conversation[]> {
  const rows = await db.getAllAsync<{ id: string; title: string; provider: AiProviderId | 'local'; model: string | null; updated_at: number; n: number }>(
    `SELECT c.id, c.title, c.provider, c.model, c.updated_at,
            (SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id = c.id) AS n
       FROM ai_conversations c ORDER BY c.updated_at DESC LIMIT 100`,
  );
  return rows.map((r) => ({ id: r.id, title: r.title, provider: r.provider, model: r.model, updatedAt: r.updated_at, messageCount: r.n }));
}

export async function getMessages(db: SQLiteDatabase, conversationId: string): Promise<StoredMessage[]> {
  const rows = await db.getAllAsync<{ id: string; role: string; content: string; created_at: number }>(
    "SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ? AND role IN ('user', 'assistant') ORDER BY created_at, rowid",
    conversationId,
  );
  return rows.map((r) => ({ id: r.id, role: r.role === 'assistant' ? 'assistant' : 'user', content: r.content, createdAt: r.created_at }));
}

export async function createConversation(db: SQLiteDatabase, firstMessage: string, provider: AiProviderId, model: string): Promise<string> {
  const id = newId();
  const t = now();
  const title = firstMessage.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat';
  await db.runAsync(
    'INSERT INTO ai_conversations (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    title,
    provider,
    model,
    t,
    t,
  );
  return id;
}

export async function addMessage(db: SQLiteDatabase, conversationId: string, role: 'user' | 'assistant', content: string): Promise<string> {
  const id = newId();
  const t = now();
  await db.runAsync('INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', id, conversationId, role, content, t);
  await db.runAsync('UPDATE ai_conversations SET updated_at = ? WHERE id = ?', t, conversationId);
  return id;
}

export async function deleteConversation(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM ai_conversations WHERE id = ?', id);
}

export async function deleteAllConversations(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM ai_conversations');
}
