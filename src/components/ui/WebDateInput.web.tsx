import { format, parse } from 'date-fns';

import { borderWidth, fontSize, radius, size, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import type { WebDateInputProps } from './WebDateInput';

const FORMATS = { date: 'yyyy-MM-dd', time: 'HH:mm', datetime: "yyyy-MM-dd'T'HH:mm" } as const;

/** Desktop / web: the browser's own date and time inputs, which also handle typing and the keyboard. */
export function WebDateInput({ mode, value, minimumDate, onChange }: WebDateInputProps) {
  const theme = useTheme();
  const c = theme.colors;
  const fmt = FORMATS[mode];
  return (
    <input
      type={mode === 'datetime' ? 'datetime-local' : mode}
      value={format(value, fmt)}
      min={minimumDate && mode !== 'time' ? format(minimumDate, fmt) : undefined}
      autoFocus
      aria-label={mode === 'time' ? 'Time' : 'Date'}
      onChange={(e) => {
        if (!e.target.value) return;
        const next = parse(e.target.value, fmt, value);
        if (!Number.isNaN(next.getTime())) onChange(next);
      }}
      style={{
        height: size.control,
        padding: `0 ${spacing.md}px`,
        fontSize: fontSize.md,
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, sans-serif',
        color: c.text,
        background: c.fill,
        border: `${borderWidth.card}px solid ${c.border}`,
        borderRadius: radius.md,
        colorScheme: theme.dark ? 'dark' : 'light',
        outline: 'none',
      }}
    />
  );
}
