import RNDateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { getPreference } from '@/db/preferences';
import { spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { Button } from './Button';
import { Sheet } from './Sheet';
import { WebDateInput } from './WebDateInput';

export type PickMode = 'date' | 'time' | 'datetime';

export interface PickRequest {
  /** Starting value shown in the picker. */
  value: Date;
  mode: PickMode;
  title?: string;
  minimumDate?: Date;
  /** Called with the chosen moment. `withTime` is false for a pure date pick (local midnight). */
  onPick: (date: Date, withTime: boolean) => void;
}

/** Android's `firstDayOfWeek` uses 0 = Sunday … 6 = Saturday, like our preference. */
const firstDay = () => getPreference('weekStartsOn');

/**
 * Native date / time picker that works in Expo Go and in builds.
 * Android: the system Material dialogs (date, then time for `datetime`).
 * iOS: an inline picker inside a bottom sheet with a Done button.
 * Web (desktop app): the browser's date / time input inside the same sheet.
 *
 * Usage: `const picker = useDateTimePicker(); picker.open({...})` and render `{picker.element}`.
 */
export function useDateTimePicker(): { open: (req: PickRequest) => void; element: ReactNode } {
  const [request, setRequest] = useState<PickRequest | null>(null);
  const [draft, setDraft] = useState<Date>(() => new Date());

  const open = (req: PickRequest) => {
    if (Platform.OS === 'android') {
      openAndroid(req);
      return;
    }
    setDraft(req.value);
    setRequest(req);
  };

  const element = request ? (
    <IosPickerSheet
      request={request}
      draft={draft}
      onDraft={setDraft}
      onClose={() => setRequest(null)}
      onDone={() => {
        const r = request;
        setRequest(null);
        r.onPick(r.mode === 'date' ? midnight(draft) : draft, r.mode !== 'date');
      }}
    />
  ) : null;

  return { open, element };
}

function openAndroid(req: PickRequest) {
  const time = (base: Date) =>
    DateTimePickerAndroid.open({
      value: base,
      mode: 'time',
      is24Hour: !usesAmPm(),
      title: req.title,
      onValueChange: (_e, picked) => req.onPick(picked, true),
    });
  if (req.mode === 'time') {
    time(req.value);
    return;
  }
  DateTimePickerAndroid.open({
    value: req.value,
    mode: 'date',
    title: req.title,
    minimumDate: req.minimumDate,
    firstDayOfWeek: firstDay(),
    onValueChange: (_e, picked) => {
      if (req.mode === 'date') {
        req.onPick(midnight(picked), false);
        return;
      }
      // Keep the previously chosen time of day when moving to the time step.
      const next = new Date(picked);
      next.setHours(req.value.getHours(), req.value.getMinutes(), 0, 0);
      time(next);
    },
  });
}

function IosPickerSheet({
  request,
  draft,
  onDraft,
  onClose,
  onDone,
}: {
  request: PickRequest;
  draft: Date;
  onDraft: (d: Date) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const theme = useTheme();
  return (
    <Sheet visible title={request.title ?? 'Pick a date'} onClose={onClose}>
      <View style={styles.body}>
        {Platform.OS === 'web' ? (
          <WebDateInput mode={request.mode} value={draft} minimumDate={request.minimumDate} onChange={onDraft} />
        ) : (
          <RNDateTimePicker
            value={draft}
            mode={request.mode}
            display={request.mode === 'time' ? 'spinner' : 'inline'}
            minimumDate={request.minimumDate}
            accentColor={theme.colors.primary}
            themeVariant={theme.dark ? 'dark' : 'light'}
            onValueChange={(_e, d) => onDraft(d)}
          />
        )}
        <Button label="Done" onPress={onDone} />
      </View>
    </Sheet>
  );
}

const midnight = (d: Date) => {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  return m;
};

/** True when the device locale formats times with AM/PM. */
function usesAmPm(): boolean {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 === true;
  } catch {
    return false;
  }
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, gap: spacing.md },
});
