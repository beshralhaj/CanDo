/**
 * Turns text shared from another app (an email from Gmail, a link from Chrome, a message) into a task draft.
 * Android only passes the shared text, so the first meaningful line becomes the title and the rest the notes.
 */
export interface SharedDraft {
  title: string;
  notes: string;
  link: string | null;
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/i;
const MAX_TITLE = 120;

/** Lines that look like email headers or boilerplate ("Subject: …" is unwrapped). */
const HEADER = /^(from|to|cc|bcc|date|sent):\s/i;

export function draftFromShared(values: string[]): SharedDraft {
  const text = values
    .map((v) => v.trim())
    .filter(Boolean)
    .join('\n\n')
    .replace(/\r\n?/g, '\n');
  const link = URL_RE.exec(text)?.[0] ?? null;
  const lines = text.split('\n');
  const subject = lines.find((l) => /^subject:\s*\S/i.test(l.trim()));
  let titleLine = subject?.trim().replace(/^subject:\s*/i, '');
  if (!titleLine) {
    titleLine = lines.map((l) => l.trim()).find((l) => l && !HEADER.test(l) && !(URL_RE.test(l) && l.replace(URL_RE, '').trim() === '')) ?? '';
  }
  // A bare link: use something readable rather than the raw URL.
  if (!titleLine && link) titleLine = `Read ${hostOf(link)}`;
  let title = titleLine.replace(URL_RE, '').replace(/\s+/g, ' ').trim() || titleLine;
  if (title.length > MAX_TITLE) title = `${title.slice(0, MAX_TITLE - 1).trimEnd()}…`;
  // Notes keep the full shared text unless it is just the title.
  const notes = text.trim() === titleLine.trim() ? '' : text.trim();
  return { title, notes, link };
}

function hostOf(url: string): string {
  const m = /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(url);
  return m ? m[1] : 'link';
}
