import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { testWebhook } from '@/features/reminders/delivery';
import {
  describeReminder,
  isValidWebhookUrl,
  PERSISTENT_REPEATS,
  type Reminder,
  type ReminderChannel,
  type ReminderOptions,
} from '@/features/reminders/reminderRepository';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const REPEATS: readonly { label: string; sec: number | null }[] = [
  { label: 'Once', sec: null },
  { label: 'Every 2 min', sec: 120 },
  { label: 'Every 5 min', sec: 300 },
  { label: 'Every 15 min', sec: 900 },
  { label: 'Every 30 min', sec: 1800 },
];
const CHANNELS: readonly { value: ReminderChannel; label: string }[] = [
  { value: 'push', label: 'Notification' },
  { value: 'webhook', label: 'Webhook' },
];

interface Props {
  reminder: Reminder;
  onClose: () => void;
  onSave: (options: ReminderOptions) => void;
}

/** Per-reminder delivery: persistent re-fires and the webhook channel (with a test send). */
export function ReminderOptionsSheet({ reminder, onClose, onSave }: Props) {
  const c = useTheme().colors;
  const [repeat, setRepeat] = useState<number | null>(reminder.options.repeatEverySec);
  const [channel, setChannel] = useState<ReminderChannel>(reminder.options.channel);
  const [url, setUrl] = useState(reminder.options.target ?? '');
  const [test, setTest] = useState<'idle' | 'sending' | 'ok' | 'fail'>('idle');
  const urlOk = isValidWebhookUrl(url);
  const location = reminder.spec.kind === 'location';

  const sendTest = async () => {
    setTest('sending');
    setTest((await testWebhook(url)) ? 'ok' : 'fail');
  };

  return (
    <Sheet visible title={describeReminder(reminder.spec)} onClose={onClose} scroll>
      <View style={styles.body}>
        {!location ? (
          <>
            <Text style={[typography.overline, { color: c.textMuted }]}>Deliver as</Text>
            <SegmentedControl segments={CHANNELS} value={channel} onChange={setChannel} />
          </>
        ) : null}

        {channel === 'push' ? (
          <>
            <Text style={[typography.overline, { color: c.textMuted }]}>Keep reminding</Text>
            <View style={styles.wrap}>
              {REPEATS.map((r) => (
                <Chip key={r.label} label={r.label} small selected={repeat === r.sec} onPress={() => setRepeat(r.sec)} />
              ))}
            </View>
            <Text style={[typography.caption, { color: c.textFaint }]}>
              {repeat
                ? `Re-notifies up to ${PERSISTENT_REPEATS} times until you open it, snooze it or mark it done.`
                : 'Notifies once (with Snooze and Mark done buttons).'}
            </Text>
          </>
        ) : (
          <>
            <TextField
              label="Webhook URL"
              value={url}
              onChangeText={(v) => {
                setUrl(v);
                setTest('idle');
              }}
              placeholder="https://ntfy.sh/my-topic"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              error={url && !urlOk ? 'Use an https:// address' : undefined}
            />
            <Text style={[typography.caption, { color: c.textFaint }]}>
              When the reminder is due, your phone sends the task title and due time as JSON to this address. It works with ntfy, Home Assistant, Discord and
              Slack webhooks. To get it by email, point it at an IFTTT, Zapier or Make webhook that forwards to your inbox. It is sent while CanDo is open; the
              installed APK also checks in the background about every 15 minutes, so it can arrive a little late.
            </Text>
            <Button
              label={test === 'sending' ? 'Sending…' : test === 'ok' ? 'Test sent ✓' : test === 'fail' ? 'Test failed — check the URL' : 'Send a test'}
              variant="soft"
              small
              disabled={!urlOk || test === 'sending'}
              onPress={() => void sendTest()}
            />
          </>
        )}

        <Button
          label="Save"
          icon="checkmark"
          disabled={channel === 'webhook' && !urlOk}
          onPress={() => onSave({ repeatEverySec: channel === 'push' ? repeat : null, channel, target: channel === 'webhook' ? url.trim() : null })}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: spacing.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
