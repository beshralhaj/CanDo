import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Card } from '@/components/ui/Card';
import { IconButton } from '@/components/ui/IconButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { getBestStreakOverall } from '@/features/habits/habitRepository';
import { getWeeklyStats, weekRange, type Breakdown, type DayStat } from '@/features/stats/statsRepository';
import { evaluateAchievements, getAchievements, levelTitle } from '@/features/stats/xp';
import { alpha } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

type Metric = 'completed' | 'focusMin';
const METRICS = [
  { value: 'completed', label: 'Tasks' },
  { value: 'focusMin', label: 'Focus' },
] as const;

export default function StatsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const [offset, setOffset] = useState(0);
  const [metric, setMetric] = useState<Metric>('completed');
  const { from, to } = weekRange(new Date(), getPreference('weekStartsOn'), offset);
  const { data } = useDbQuery(
    async (db) => {
      await evaluateAchievements(db, await getBestStreakOverall(db));
      return { stats: await getWeeklyStats(db, from, to), achievements: await getAchievements(db) };
    },
    [from.getTime()],
  );

  if (!data) return null;
  const { stats, achievements } = data;
  const lvl = stats.level;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={[styles.levelCard, { backgroundColor: c.primary }]}>
        <View style={styles.levelTop}>
          <View style={[styles.levelBadge, { backgroundColor: alpha(c.primaryText, 0.15) }]}>
            <Text style={[styles.levelNum, { color: c.primaryText }]}>{lvl.level}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={[styles.levelTitle, { color: c.primaryText }]}>{levelTitle(lvl.level)}</Text>
            <Text style={[styles.levelSub, { color: c.primaryText }]}>
              {lvl.total.toLocaleString()} XP total · {lvl.needed - lvl.into} XP to level {lvl.level + 1}
            </Text>
          </View>
        </View>
        <View style={[styles.xpTrack, { backgroundColor: alpha(c.primaryText, 0.2) }]}>
          <View style={[styles.xpFill, { backgroundColor: c.primaryText, width: `${Math.round(lvl.progress * 100)}%` }]} />
        </View>
        <Text style={[styles.levelSub, { color: c.primaryText }]}>+{stats.xpThisWeek} XP this week · tasks, focus and habits all count</Text>
      </View>

      <View style={styles.weekNav}>
        <IconButton icon="chevron-back" accessibilityLabel="Previous week" onPress={() => setOffset((o) => o - 1)} />
        <Text style={[typography.headline, styles.flex, styles.center, { color: c.text }]}>
          {offset === 0 ? 'This week' : offset === -1 ? 'Last week' : `${format(from, 'MMM d')} – ${format(new Date(to.getTime() - 1), 'MMM d')}`}
        </Text>
        <IconButton icon="chevron-forward" accessibilityLabel="Next week" disabled={offset >= 0} onPress={() => setOffset((o) => Math.min(0, o + 1))} />
      </View>

      <View style={styles.tiles}>
        <Tile icon="checkmark-done" label="Completed" value={String(stats.completed)} tint={c.success} />
        <Tile icon="pie-chart-outline" label="On-time rate" value={stats.dueThisWeek ? `${Math.round(stats.completionRate * 100)}%` : '—'} tint={c.primary} />
        <Tile icon="timer-outline" label="Focus" value={stats.focusMin >= 60 ? `${(stats.focusMin / 60).toFixed(1)}h` : `${stats.focusMin}m`} tint={c.accent} />
        <Tile icon="leaf-outline" label="Habits" value={`${Math.round(stats.habitRate * 100)}%`} tint={c.warning} />
      </View>

      <Card padded>
        <View style={styles.chartHead}>
          <Text style={[typography.bodyStrong, styles.flex, { color: c.text }]}>Daily</Text>
          <View style={styles.metric}>
            <SegmentedControl segments={METRICS} value={metric} onChange={setMetric} />
          </View>
        </View>
        <BarChart days={stats.days} metric={metric} />
      </Card>

      {stats.byList.length > 0 ? (
        <>
          <SectionHeader title="Completed by list" />
          <Card padded>
            <Bars items={stats.byList} />
          </Card>
        </>
      ) : null}
      {stats.byTag.length > 0 ? (
        <>
          <SectionHeader title="Completed by tag" />
          <Card padded>
            <Bars items={stats.byTag} prefix="#" />
          </Card>
        </>
      ) : null}

      <SectionHeader title={`Achievements · ${achievements.filter((a) => a.unlockedAt).length}/${achievements.length}`} />
      <View style={styles.badges}>
        {achievements.map((a) => {
          const unlocked = a.unlockedAt !== null;
          const pct = Math.min(1, a.progress / a.target);
          return (
            <View
              key={a.key}
              style={[styles.badge, { backgroundColor: c.surface, borderColor: unlocked ? alpha(c.warning, 0.5) : c.border }]}
              accessibilityLabel={`${a.title}: ${a.description}. ${unlocked ? 'Unlocked' : `${Math.round(pct * 100)}%`}`}
            >
              <View style={[styles.badgeIcon, { backgroundColor: unlocked ? alpha(c.warning, 0.18) : c.fill }]}>
                <Ionicons name={a.icon as 'trophy'} size={22} color={unlocked ? c.warning : c.textFaint} />
              </View>
              <Text style={[typography.callout, styles.center, { color: unlocked ? c.text : c.textMuted, fontWeight: '700' }]} numberOfLines={1}>
                {a.title}
              </Text>
              <Text style={[typography.caption, styles.center, { color: c.textFaint }]} numberOfLines={2}>
                {a.description}
              </Text>
              {!unlocked ? (
                <View style={[styles.badgeTrack, { backgroundColor: c.fill }]}>
                  <View style={[styles.badgeFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: c.primary }]} />
                </View>
              ) : (
                <Text style={[typography.caption, { color: c.warning }]}>{format(a.unlockedAt ?? 0, 'MMM d, yyyy')}</Text>
              )}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

function Tile({
  icon,
  label,
  value,
  tint,
}: {
  icon: 'checkmark-done' | 'pie-chart-outline' | 'timer-outline' | 'leaf-outline';
  label: string;
  value: string;
  tint: string;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <Ionicons name={icon} size={18} color={tint} />
      <Text style={[typography.title, { color: theme.colors.text }]}>{value}</Text>
      <Text style={[typography.caption, { color: theme.colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function BarChart({ days, metric }: { days: DayStat[]; metric: Metric }) {
  const theme = useTheme();
  const c = theme.colors;
  const [g0, g1] = theme.gradient;
  const max = Math.max(1, ...days.map((d) => d[metric]));
  const H = 140;
  const today = format(new Date(), 'yyyy-MM-dd');
  return (
    <View style={styles.chart}>
      {days.map((d) => {
        const v = d[metric];
        const h = Math.max(v > 0 ? 6 : 2, (v / max) * H);
        return (
          <View key={d.day} style={styles.barCol} accessibilityLabel={`${d.label}: ${v} ${metric === 'completed' ? 'tasks' : 'minutes'}`}>
            <Text style={[typography.caption, { color: c.textMuted }]}>{v > 0 ? v : ''}</Text>
            <Svg width={22} height={h}>
              <Defs>
                <LinearGradient id={`bar-${d.day}`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={g0} />
                  <Stop offset="1" stopColor={g1} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={22} height={h} rx={6} fill={v > 0 ? `url(#bar-${d.day})` : c.fill} />
            </Svg>
            <Text style={[typography.caption, { color: d.day === today ? c.primary : c.textFaint, fontWeight: d.day === today ? '800' : '500' }]}>
              {d.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Bars({ items, prefix = '' }: { items: Breakdown[]; prefix?: string }) {
  const theme = useTheme();
  const c = theme.colors;
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <View style={styles.bars}>
      {items.slice(0, 8).map((i) => (
        <View key={i.name} style={styles.barRow}>
          <Text style={[typography.callout, styles.barLabel, { color: c.text }]} numberOfLines={1}>
            {prefix}
            {i.name}
          </Text>
          <View style={[styles.barTrack, { backgroundColor: c.fill }]}>
            <View style={[styles.barFill, { width: `${(i.count / max) * 100}%`, backgroundColor: i.color ?? c.primary }]} />
          </View>
          <Text style={[typography.callout, styles.barCount, { color: c.textMuted }]}>{i.count}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  levelCard: { borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md },
  levelTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  levelBadge: { width: 52, height: 52, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  levelNum: typography.stat,
  levelTitle: typography.title3,
  levelSub: { ...typography.caption, opacity: 0.85 },
  xpTrack: { height: 10, borderRadius: radius.pill, overflow: 'hidden' },
  xpFill: { height: 10, borderRadius: radius.pill },
  weekNav: { flexDirection: 'row', alignItems: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { width: '48.5%', flexGrow: 1, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth * 2, padding: spacing.md, gap: 2 },
  chartHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  metric: { width: 170 },
  chart: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 190 },
  barCol: { alignItems: 'center', gap: 4, flex: 1 },
  bars: { gap: spacing.sm },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  barLabel: { width: 96 },
  barTrack: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  barFill: { height: 10, borderRadius: 5 },
  barCount: { width: 30, textAlign: 'right' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  badge: { width: '31.5%', flexGrow: 1, borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, alignItems: 'center', gap: 4 },
  badgeIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badgeTrack: { alignSelf: 'stretch', height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 4 },
  badgeFill: { height: 4, borderRadius: 2 },
});
