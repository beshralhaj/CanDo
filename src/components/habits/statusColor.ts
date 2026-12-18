import type { HabitStatus } from '@/features/habits/habitRepository';
import { alpha } from '@/theme/color';

/** Colour of a habit day cell for a given log status. */
export function statusColor(status: HabitStatus | null, tint: string, c: { fill: string; danger: string; warning: string }): string {
  switch (status) {
    case 'done':
      return tint;
    case 'partial':
      return alpha(tint, 0.45);
    case 'skipped':
      return alpha(c.warning, 0.75);
    case 'missed':
      return alpha(c.danger, 0.55);
    default:
      return c.fill;
  }
}
