const map = new Map<string, string>();
const Storage = {
  getItemSync: (k: string): string | null => map.get(k) ?? null,
  setItemSync: (k: string, v: string): void => void map.set(k, v),
};
export default Storage;
