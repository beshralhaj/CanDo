import { useState } from 'react';

import { getPreference, setPreference, type Preferences } from '@/db/preferences';

/** Local state mirroring one kv-store preference; writes through on every change. */
export function usePreference<K extends keyof Preferences>(name: K): [Preferences[K], (value: Preferences[K]) => void] {
  const [value, setValue] = useState<Preferences[K]>(() => getPreference(name));
  const update = (next: Preferences[K]) => {
    setPreference(name, next);
    setValue(next);
  };
  return [value, update];
}
