import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { DARK, LIGHT, type Palette } from './palette';

/** "CanDo · Progress": today's completion, focus time, a 7-day chart and the best habit streak. */
export interface ProgressWidgetData {
  doneToday: number;
  totalToday: number;
  focusMin: number;
  bestStreak: number;
  /** Tasks completed per day, oldest first (7 days, today last). */
  week: { label: string; count: number }[];
}

function Stat({ p, value, label }: { p: Palette; value: string; label: string }) {
  return (
    <FlexWidget style={{ flex: 1, flexDirection: 'column', alignItems: 'center' }}>
      <TextWidget text={value} style={{ fontSize: 18, fontWeight: '700', color: p.text }} />
      <TextWidget text={label} style={{ fontSize: 11, color: p.muted }} />
    </FlexWidget>
  );
}

const BAR_MAX = 52;

export function ProgressWidget({ doneToday, totalToday, focusMin, bestStreak, week, dark = false }: ProgressWidgetData & { dark?: boolean }) {
  const p = dark ? DARK : LIGHT;
  const max = Math.max(1, ...week.map((d) => d.count));
  const pct = totalToday === 0 ? 0 : Math.round((doneToday / totalToday) * 100);
  return (
    <FlexWidget
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: 22, padding: 12, flexDirection: 'column' }}
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'cando://stats' }}
      accessibilityLabel="Open statistics"
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
        <TextWidget text="Progress" style={{ fontSize: 16, fontWeight: '700', color: p.text }} />
        <FlexWidget style={{ flex: 1 }} />
        <TextWidget text={totalToday === 0 ? 'Nothing due today' : `${pct}% of today done`} style={{ fontSize: 12, color: p.muted }} />
      </FlexWidget>
      {/* Today's completion bar */}
      <FlexWidget style={{ width: 'match_parent', height: 6, backgroundColor: p.track, borderRadius: 3, flexDirection: 'row', marginBottom: 10 }}>
        {pct > 0 ? <FlexWidget style={{ flex: pct, height: 6, backgroundColor: p.success, borderRadius: 3 }} /> : null}
        {pct < 100 ? <FlexWidget style={{ flex: 100 - pct, height: 6 }} /> : null}
      </FlexWidget>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', marginBottom: 8 }}>
        <Stat p={p} value={`${doneToday}/${totalToday}`} label="tasks" />
        <Stat p={p} value={focusMin >= 60 ? `${Math.floor(focusMin / 60)}h${focusMin % 60 ? ` ${focusMin % 60}m` : ''}` : `${focusMin}m`} label="focus" />
        <Stat p={p} value={String(bestStreak)} label="best streak" />
      </FlexWidget>
      {/* 7-day completed chart */}
      <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'row', alignItems: 'flex-end' }}>
        {week.map((d, i) => (
          <FlexWidget key={i} style={{ flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: 'match_parent' }}>
            <TextWidget text={d.count > 0 ? String(d.count) : ''} style={{ fontSize: 9, color: p.muted }} />
            <FlexWidget
              style={{
                width: 14,
                height: Math.max(3, Math.round((d.count / max) * BAR_MAX)),
                backgroundColor: i === week.length - 1 ? p.accent : d.count > 0 ? p.muted : p.track,
                borderRadius: 4,
              }}
            />
            <TextWidget text={d.label} style={{ fontSize: 10, color: i === week.length - 1 ? p.text : p.muted, marginTop: 2 }} />
          </FlexWidget>
        ))}
      </FlexWidget>
    </FlexWidget>
  );
}
