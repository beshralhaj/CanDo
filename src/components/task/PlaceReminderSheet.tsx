import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { backgroundGeofencingSupported, currentPlace, requestBackgroundLocation, searchPlace, type PlaceResult } from '@/features/reminders/geofence';
import type { GeofenceEvent, PlaceSpec } from '@/features/reminders/reminderRepository';
import { radius as radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const RADII = [100, 200, 500, 1000] as const;
const EVENTS = [
  { value: 'enter', label: 'When I arrive' },
  { value: 'exit', label: 'When I leave' },
] as const;

interface Props {
  visible: boolean;
  onClose: () => void;
  onSave: (place: Omit<PlaceSpec, 'kind'>) => void;
}

/** Pick a place (current location or an address) + arrive/leave + radius for a location reminder. */
export function PlaceReminderSheet({ visible, onClose, onSave }: Props) {
  const theme = useTheme();
  const c = theme.colors;
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState<PlaceResult | null>(null);
  const [name, setName] = useState('');
  const [event, setEvent] = useState<GeofenceEvent>('enter');
  const [radiusM, setRadiusM] = useState<number>(200);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = (result: PlaceResult | { error: string }) => {
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError(null);
    setPlace(result);
    setName(result.name);
  };

  const run = async (fn: () => Promise<PlaceResult | { error: string }>) => {
    setBusy(true);
    apply(await fn());
    setBusy(false);
  };

  const save = async () => {
    if (!place) return;
    // Background access lets geofences fire with CanDo closed (APK). Refusing is fine:
    // places are then checked whenever the app opens.
    await requestBackgroundLocation();
    onSave({ latitude: place.latitude, longitude: place.longitude, radiusM, event, placeName: name.trim() || place.name });
    setPlace(null);
    setQuery('');
    setName('');
  };

  return (
    <Sheet visible={visible} title="Remind me at a place" onClose={onClose} scroll>
      <View style={styles.body}>
        <Button label="Use my current location" icon="locate-outline" variant="soft" onPress={() => void run(currentPlace)} disabled={busy} />
        <View style={styles.searchRow}>
          <View style={styles.flex}>
            <TextField value={query} onChangeText={setQuery} placeholder="…or search an address" returnKeyType="search" onSubmitEditing={() => void run(() => searchPlace(query))} />
          </View>
          <Button label="Find" small variant="soft" onPress={() => void run(() => searchPlace(query))} disabled={busy || !query.trim()} />
        </View>
        {busy ? <ActivityIndicator color={c.primary} /> : null}
        {error ? <Text style={[typography.caption, { color: c.danger }]}>{error}</Text> : null}

        {place ? (
          <>
            <View style={[styles.found, { backgroundColor: c.primarySoft, borderColor: c.border }]}>
              <Ionicons name="location" size={18} color={c.primary} />
              <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
                {place.latitude.toFixed(5)}, {place.longitude.toFixed(5)}
              </Text>
            </View>
            <TextField label="Place name" value={name} onChangeText={setName} placeholder="e.g. Home, Gym, Supermarket" maxLength={60} />
            <SegmentedControl segments={EVENTS} value={event} onChange={setEvent} />
            <Text style={[typography.overline, { color: c.textMuted }]}>Radius</Text>
            <View style={styles.wrap}>
              {RADII.map((r) => (
                <Chip key={r} label={r >= 1000 ? `${r / 1000} km` : `${r} m`} small selected={radiusM === r} onPress={() => setRadiusM(r)} />
              ))}
            </View>
            <Button label="Save place reminder" icon="checkmark" onPress={() => void save()} />
          </>
        ) : null}

        <Text style={[typography.caption, { color: c.textFaint }]}>
          {backgroundGeofencingSupported
            ? 'Choose “Allow all the time” when asked so CanDo can alert you even when it’s closed. Your location never leaves this device.'
            : 'In Expo Go, places are checked each time you open CanDo. The installed APK alerts you in the background. Your location never leaves this device.'}
        </Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: spacing.lg },
  searchRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  found: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
