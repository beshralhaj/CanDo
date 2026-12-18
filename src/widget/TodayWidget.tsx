import { FlexWidget, TextWidget, type ColorProp } from 'react-native-android-widget';

/**
 * Android home-screen widget ("CanDo · Today"). Rendered by react-native-android-widget into
 * native RemoteViews — only its widget primitives may be used here, never regular RN views.
 * Only imported in the APK (see src/widget/index.ts); never in Expo Go.
 */
export interface WidgetTask {
  id: string;
  title: string;
  time: string | null;
  overdue: boolean;
  priority: number;
}

interface Palette {
  bg: ColorProp;
  card: ColorProp;
  text: ColorProp;
  muted: ColorProp;
  accent: ColorProp;
  danger: ColorProp;
  accentText: ColorProp;
}

const LIGHT: Palette = { bg: '#F8FAFC', card: '#FFFFFF', text: '#1E2B38', muted: '#64748B', accent: '#2C3E50', danger: '#D64545', accentText: '#FFFFFF' };
const DARK: Palette = { bg: '#0E1621', card: '#16202D', text: '#F1F5F9', muted: '#94A3B8', accent: '#A9BCD6', danger: '#FF6B6E', accentText: '#0E1621' };
const PRIORITY: ColorProp[] = ['#94A3B8', '#3B82F6', '#F59E0B', '#E5484D'];

export function TodayWidget({ tasks, total, dark = false }: { tasks: WidgetTask[]; total: number; dark?: boolean }) {
  const p = dark ? DARK : LIGHT;
  return (
    <FlexWidget
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: 22, padding: 14, flexDirection: 'column' }}
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'cando://' }}
      accessibilityLabel="Open CanDo"
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
          <TextWidget text="Today" style={{ fontSize: 17, fontWeight: '700', color: p.text }} />
          <TextWidget text={total === 0 ? 'All clear ✓' : `${total} to do`} style={{ fontSize: 12, color: p.muted }} />
        </FlexWidget>
        <FlexWidget
          style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'cando://add' }}
          accessibilityLabel="Add a task"
        >
          <TextWidget text="+" style={{ fontSize: 22, color: p.accentText, fontWeight: '700' }} />
        </FlexWidget>
      </FlexWidget>
      {tasks.length === 0 ? (
        <TextWidget text="Nothing due today. Tap + to add a task." style={{ fontSize: 13, color: p.muted }} />
      ) : (
        tasks.map((t) => (
          <FlexWidget
            key={t.id}
            style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', backgroundColor: p.card, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6, borderLeftWidth: 3, borderLeftColor: PRIORITY[t.priority] ?? PRIORITY[0] }}
            clickAction="OPEN_URI"
            clickActionData={{ uri: `cando://task/${t.id}` }}
            accessibilityLabel={t.title}
          >
            <FlexWidget style={{ flex: 1 }}>
              <TextWidget text={t.title} maxLines={1} truncate="END" style={{ fontSize: 14, color: p.text }} />
            </FlexWidget>
            {t.time ? <TextWidget text={t.time} style={{ fontSize: 12, color: t.overdue ? p.danger : p.muted, marginLeft: 8 }} /> : null}
          </FlexWidget>
        ))
      )}
    </FlexWidget>
  );
}
