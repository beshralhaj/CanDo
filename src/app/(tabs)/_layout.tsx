import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import { useQuickActionRouting } from 'expo-quick-actions/router';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeaderActions } from '@/components/ui/HeaderActions';
import { useLayout } from '@/hooks/useLayout';
import { KovaGlyph } from '@/features/ai/KovaAvatar';
import { setupQuickActions } from '@/features/shortcuts/quickActions';
import { borderWidth, size, spacing, typography } from '@/theme/tokens';
import { haptic } from '@/components/ui/haptics';
import { useTheme } from '@/theme/useTheme';

/** Five core tabs. Search, Habits and Settings live in every tab header. */
export default function TabsLayout() {
  const theme = useTheme();
  // App-icon shortcuts (New task / Today / Ask Kova) navigate via params.href.
  useQuickActionRouting();
  useEffect(() => {
    void setupQuickActions();
  }, []);
  const c = theme.colors;
  const insets = useSafeAreaInsets();
  // Tablets / iPads: the tab bar becomes a side rail and content is centred at a readable width.
  const layout = useLayout(RAIL_WIDTH);
  return (
    <Tabs
      screenListeners={{ tabPress: () => haptic.select() }}
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: c.background },
        headerTintColor: c.text,
        headerTitleStyle: { fontWeight: '800', fontSize: typography.title3.fontSize },
        headerTitleAlign: 'left',
        headerRight: () => <HeaderActions />,
        sceneStyle: { backgroundColor: c.background, paddingHorizontal: layout.gutter },
        tabBarPosition: layout.rail ? 'left' : 'bottom',
        tabBarVariant: layout.rail ? 'material' : 'uikit',
        tabBarLabelPosition: layout.rail ? 'below-icon' : undefined,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textFaint,
        tabBarLabelStyle: styles.label,
        // Rail items: tight side padding so longer labels such as "Calendar" fit.
        tabBarItemStyle: layout.rail ? { paddingHorizontal: spacing.xxs } : undefined,
        tabBarStyle: layout.rail
          ? {
              backgroundColor: c.tabBar,
              borderRightColor: c.border,
              borderRightWidth: borderWidth.hairline,
              width: RAIL_WIDTH,
              paddingTop: insets.top + spacing.sm,
              elevation: 0,
            }
          : {
              backgroundColor: c.tabBar,
              borderTopColor: c.border,
              borderTopWidth: borderWidth.hairline,
              height: size.header + spacing.xs + insets.bottom,
              paddingTop: spacing.xs + spacing.xxs,
              elevation: 0,
            },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Today',
          tabBarIcon: ({ color, focused, size }) => <Ionicons name={focused ? 'sunny' : 'sunny-outline'} size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="lists"
        options={{
          title: 'Tasks',
          tabBarIcon: ({ color, focused, size }) => <Ionicons name={focused ? 'checkbox' : 'checkbox-outline'} size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
          tabBarIcon: ({ color, focused, size }) => <Ionicons name={focused ? 'calendar' : 'calendar-outline'} size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="focus"
        options={{
          title: 'Focus',
          tabBarIcon: ({ color, focused, size }) => <Ionicons name={focused ? 'timer' : 'timer-outline'} size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="kova"
        options={{
          title: 'Kova',
          tabBarIcon: ({ color, size }) => <KovaGlyph size={size} color={color as string} />,
        }}
      />
    </Tabs>
  );
}

/** Wide enough for the longest label ("Calendar") inside the material rail's own padding. */
const RAIL_WIDTH = 104;

const styles = StyleSheet.create({
  label: { ...typography.label, marginBottom: spacing.xxs },
});
