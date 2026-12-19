import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { DARK, LIGHT } from './palette';

/** "CanDo · Habits": today's habits; tapping one checks it in without opening the app. */
export interface WidgetHabit {
  id: string;
  name: string;
  done: boolean;
  progress: string | null;
  streak: number;
  color: string;
}

export const HABIT_TAP = 'HABIT_TAP';

export function HabitsWidget({ habits, dark = false }: { habits: WidgetHabit[]; dark?: boolean }) {
  const p = dark ? DARK : LIGHT;
  const doneCount = habits.filter((h) => h.done).length;
  return (
    <FlexWidget style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: 22, padding: 12, flexDirection: 'column' }}>
      <FlexWidget
        style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'cando://habits' }}
        accessibilityLabel="Open habits"
      >
        <TextWidget text="Habits" style={{ fontSize: 16, fontWeight: '700', color: p.text }} />
        <FlexWidget style={{ flex: 1 }} />
        <TextWidget text={habits.length === 0 ? '' : `${doneCount}/${habits.length} today`} style={{ fontSize: 12, color: p.muted }} />
      </FlexWidget>
      {habits.length === 0 ? (
        <TextWidget text="No habits due today. Tap to add one." style={{ fontSize: 13, color: p.muted }} clickAction="OPEN_URI" clickActionData={{ uri: 'cando://habit-form' }} />
      ) : (
        habits.map((h) => (
          <FlexWidget
            key={h.id}
            style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', backgroundColor: p.card, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 5 }}
            clickAction={HABIT_TAP}
            clickActionData={{ id: h.id }}
            accessibilityLabel={`${h.name}, ${h.done ? 'done' : 'tap to check in'}`}
          >
            <FlexWidget
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                borderWidth: 2,
                borderColor: h.color as `#${string}`,
                backgroundColor: (h.done ? h.color : p.card) as `#${string}`,
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: 10,
              }}
            >
              <TextWidget text={h.done ? '✓' : ''} style={{ fontSize: 11, color: '#FFFFFF', fontWeight: '700' }} />
            </FlexWidget>
            <FlexWidget style={{ flex: 1 }}>
              <TextWidget text={h.name} maxLines={1} truncate="END" style={{ fontSize: 14, color: p.text }} />
            </FlexWidget>
            <TextWidget
              text={[h.progress, h.streak > 0 ? `${h.streak}d streak` : null].filter(Boolean).join(' · ')}
              style={{ fontSize: 11, color: p.muted, marginLeft: 6 }}
            />
          </FlexWidget>
        ))
      )}
    </FlexWidget>
  );
}
