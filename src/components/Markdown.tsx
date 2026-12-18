import { Fragment, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/**
 * Small dependency-free Markdown renderer for task notes.
 * Blocks: # headings (1–3), paragraphs, - / * / 1. lists, - [ ] / - [x] tasks, > quotes, ``` code, ---
 * Inline: **bold**, *italic* / _italic_, `code`, ~~strike~~, [label](https://link)
 */
type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string; ordered: string | null; checked: boolean | null; indent: number }
  | { type: 'quote'; text: string }
  | { type: 'code'; text: string }
  | { type: 'rule' };

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, text: heading[2] });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ type: 'rule' });
      continue;
    }
    const task = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (task) {
      flush();
      blocks.push({ type: 'bullet', text: task[3], ordered: null, checked: task[2] !== ' ', indent: task[1].length });
      continue;
    }
    const bullet = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      flush();
      blocks.push({ type: 'bullet', text: bullet[3], ordered: bullet[2] ?? null, checked: null, indent: bullet[1].length });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      blocks.push({ type: 'quote', text: quote[1] });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

function renderInline(text: string, colors: { code: string; codeBg: string; link: string }): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    key += 1;
    if (token.startsWith('**') || token.startsWith('__')) {
      out.push(<Text key={key} style={styles.bold}>{token.slice(2, -2)}</Text>);
    } else if (token.startsWith('~~')) {
      out.push(<Text key={key} style={styles.strike}>{token.slice(2, -2)}</Text>);
    } else if (token.startsWith('`')) {
      out.push(
        <Text key={key} style={[styles.inlineCode, { color: colors.code, backgroundColor: colors.codeBg }]}>
          {token.slice(1, -1)}
        </Text>,
      );
    } else if (token.startsWith('[')) {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      const url = link?.[2] ?? '';
      const safe = /^(https?:|mailto:|tel:)/i.test(url);
      out.push(
        <Text
          key={key}
          style={[styles.link, { color: colors.link }]}
          onPress={safe ? () => void Linking.openURL(url) : undefined}
          accessibilityRole="link"
        >
          {link?.[1] ?? token}
        </Text>,
      );
    } else {
      out.push(<Text key={key} style={styles.italic}>{token.slice(1, -1)}</Text>);
    }
    last = index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const theme = useTheme();
  const c = theme.colors;
  const inlineColors = { code: c.danger, codeBg: c.surfaceAlt, link: c.primary };
  const blocks = parseBlocks(source);

  return (
    <View>
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'heading':
            return (
              <Text
                key={i}
                style={[styles.heading, { color: c.text, fontSize: [0, fontSize.xl, fontSize.lg + 2, fontSize.lg][block.level] }]}
              >
                {renderInline(block.text, inlineColors)}
              </Text>
            );
          case 'paragraph':
            return (
              <Text key={i} style={[styles.paragraph, { color: c.text }]}>
                {renderInline(block.text, inlineColors)}
              </Text>
            );
          case 'bullet': {
            const marker = block.checked !== null ? (block.checked ? '☑' : '☐') : block.ordered ? `${block.ordered}.` : '•';
            return (
              <View key={i} style={[styles.bulletRow, { paddingLeft: Math.min(block.indent, 8) * 6 }]}>
                <Text style={[styles.marker, { color: c.textMuted }]}>{marker}</Text>
                <Text
                  style={[
                    styles.paragraph,
                    styles.bulletText,
                    { color: block.checked ? c.textFaint : c.text },
                    block.checked === true && styles.strike,
                  ]}
                >
                  {renderInline(block.text, inlineColors)}
                </Text>
              </View>
            );
          }
          case 'quote':
            return (
              <View key={i} style={[styles.quote, { borderLeftColor: c.primary, backgroundColor: c.surfaceAlt }]}>
                <Text style={[styles.paragraph, { color: c.textMuted }]}>{renderInline(block.text, inlineColors)}</Text>
              </View>
            );
          case 'code':
            return (
              <View key={i} style={[styles.codeBlock, { backgroundColor: c.surfaceAlt }]}>
                <Text style={[styles.codeText, { color: c.text }]}>{block.text}</Text>
              </View>
            );
          case 'rule':
            return <View key={i} style={[styles.rule, { backgroundColor: c.border }]} />;
          default:
            return <Fragment key={i} />;
        }
      })}
    </View>
  );
}

const MONO = 'monospace';

const styles = StyleSheet.create({
  heading: { fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.xs },
  paragraph: { fontSize: fontSize.md, lineHeight: 22, marginBottom: spacing.sm },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through' },
  link: { textDecorationLine: 'underline' },
  inlineCode: { fontFamily: MONO, fontSize: fontSize.sm, borderRadius: 4 },
  bulletRow: { flexDirection: 'row', gap: spacing.sm },
  marker: { fontSize: fontSize.md, lineHeight: 22, minWidth: 16 },
  bulletText: { flex: 1, marginBottom: 2 },
  quote: { borderLeftWidth: 3, paddingLeft: spacing.md, paddingTop: spacing.sm, borderRadius: 4, marginBottom: spacing.sm },
  codeBlock: { borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  codeText: { fontFamily: MONO, fontSize: fontSize.sm, lineHeight: 19 },
  rule: { height: StyleSheet.hairlineWidth * 2, marginVertical: spacing.md },
});
