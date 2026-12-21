import type { PickMode } from './DateTimePicker';

export interface WebDateInputProps {
  mode: PickMode;
  value: Date;
  minimumDate?: Date;
  onChange: (date: Date) => void;
}

/** Phones use the native picker; the web version lives in WebDateInput.web.tsx. */
export function WebDateInput(_props: WebDateInputProps) {
  return null;
}
