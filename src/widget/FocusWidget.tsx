import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { DARK, LIGHT, type Palette } from './palette';

/** "CanDo · Focus": today's focus time and one-tap timers (Pomodoro, stopwatch, short break). */
export interface FocusWidgetData {
  focusMin: number;
  pomodoros: number;
  sessions: number;
}

function TimerButton({ p, label, sub, uri, primary }: { p: Palette; label: string; sub: string; uri: string; primary?: boolean }) {
  return (
    <FlexWidget
      style={{ flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? p.accent : p.card, borderRadius: 14, paddingVertical: 8, marginHorizontal: 3 }}
      clickAction="OPEN_URI"
      clickActionData={{ uri }}
      accessibilityLabel={`Start ${label}`}
    >
      <TextWidget text={label} style={{ fontSize: 13, fontWeight: '700', color: primary ? p.accentText : p.text }} />
      <TextWidget text={sub} style={{ fontSize: 11, color: primary ? p.accentText : p.muted }} />
    </FlexWidget>
  );
}

export function FocusWidget({ focusMin, pomodoros, dark = false }: FocusWidgetData & { dark?: boolean }) {
  const p = dark ? DARK : LIGHT;
  const hours = Math.floor(focusMin / 60);
  const time = hours > 0 ? `${hours}h ${focusMin % 60}m` : `${focusMin}m`;
  return (
    <FlexWidget
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: 22, padding: 12, flexDirection: 'column' }}
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'cando://focus' }}
      accessibilityLabel="Open the focus timer"
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
          <TextWidget text="Focus" style={{ fontSize: 16, fontWeight: '700', color: p.text }} />
          <TextWidget text={`${time} today · ${pomodoros} pomodoro${pomodoros === 1 ? '' : 's'}`} style={{ fontSize: 12, color: p.muted }} />
        </FlexWidget>
      </FlexWidget>
      <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'row' }}>
        <TimerButton p={p} label="Pomodoro" sub="25 min" uri="cando://focus?start=pomodoro" primary />
        <TimerButton p={p} label="Stopwatch" sub="Count up" uri="cando://focus?start=stopwatch" />
      </FlexWidget>
    </FlexWidget>
  );
}
