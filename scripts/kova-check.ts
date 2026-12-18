/**
 * Verifies the exact HTTP requests Kova sends to each provider (fetch is mocked — no network, no keys).
 * Usage: npm run check:db (chained) or tsx scripts/kova-check.ts
 */
import assert from 'node:assert/strict';

import { AiError, sendChat } from '../src/features/ai/client';
import { ANTHROPIC_VERSION } from '../src/features/ai/providers';

interface Captured {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

let captured: Captured | null = null;
let nextResponse: { status: number; body: unknown } = { status: 200, body: {} };

globalThis.fetch = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
  captured = { url, headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> };
  return new Response(JSON.stringify(nextResponse.body), { status: nextResponse.status, headers: { 'content-type': 'application/json' } });
}) as unknown as typeof fetch;

const base = { apiKey: 'test-key-123', system: 'You are Kova.', messages: [{ role: 'user' as const, content: 'Hi' }, { role: 'assistant' as const, content: 'Hello' }, { role: 'user' as const, content: 'Plan my day' }] };

async function main() {
  // Anthropic
  nextResponse = { status: 200, body: { content: [{ type: 'text', text: 'Sure.' }], stop_reason: 'end_turn' } };
  assert.equal(await sendChat({ ...base, provider: 'anthropic', model: 'claude-sonnet-5-5' }), 'Sure.');
  const a = captured as Captured | null;
  assert.ok(a);
  assert.equal(a.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(a.headers['anthropic-version'], '2026-10-21');
  assert.equal(ANTHROPIC_VERSION, '2026-10-21');
  assert.equal(a.headers['x-api-key'], 'test-key-123');
  for (const p of ['temperature', 'top_p', 'top_k']) assert.ok(!(p in a.body), `Anthropic request must not send ${p}`);
  assert.equal(a.body.system, 'You are Kova.');
  assert.equal(a.body.model, 'claude-sonnet-5-5');
  assert.equal((a.body.messages as unknown[]).length, 3);
  console.log('✓ Anthropic: Messages API, anthropic-version 2026-10-21, no sampling params');

  // OpenAI
  nextResponse = { status: 200, body: { choices: [{ message: { content: 'Done.' } }] } };
  assert.equal(await sendChat({ ...base, provider: 'openai', model: 'gpt-6.2-sol' }), 'Done.');
  const o = captured as Captured | null;
  assert.ok(o);
  assert.equal(o.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(o.headers.Authorization, 'Bearer test-key-123');
  assert.equal(o.body.model, 'gpt-6.2-sol');
  assert.deepEqual((o.body.messages as { role: string }[]).map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  console.log('✓ OpenAI: chat completions with system message');

  // Gemini
  nextResponse = { status: 200, body: { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'Ok!' }] } }] } };
  assert.equal(await sendChat({ ...base, provider: 'gemini', model: 'gemini-4-hydrogen' }), 'Ok!', 'thought parts are dropped');
  const g = captured as Captured | null;
  assert.ok(g);
  assert.equal(g.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent');
  assert.equal(g.headers['x-goog-api-key'], 'test-key-123');
  assert.ok(!g.url.includes('test-key-123'), 'key is sent as a header, never in the URL');
  assert.deepEqual((g.body.contents as { role: string }[]).map((m) => m.role), ['user', 'model', 'user']);
  console.log('✓ Gemini: generateContent, key in header, roles mapped');

  // Errors
  nextResponse = { status: 401, body: { error: { message: 'invalid x-api-key' } } };
  await assert.rejects(sendChat({ ...base, provider: 'anthropic', model: 'claude-sonnet-5-5' }), (e: unknown) => e instanceof AiError && e.kind === 'auth' && !e.message.includes('test-key-123'));
  nextResponse = { status: 404, body: { error: { message: 'model: nope' } } };
  await assert.rejects(sendChat({ ...base, provider: 'openai', model: 'nope' }), (e: unknown) => e instanceof AiError && e.kind === 'model');
  nextResponse = { status: 429, body: {} };
  await assert.rejects(sendChat({ ...base, provider: 'gemini', model: 'x' }), (e: unknown) => e instanceof AiError && e.kind === 'rate');
  await assert.rejects(sendChat({ ...base, apiKey: '', provider: 'gemini', model: 'x' }), (e: unknown) => e instanceof AiError && e.kind === 'auth');
  console.log('✓ errors classified (auth / model / rate / missing key) without echoing the key');

  console.log('\nAll Kova client checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
