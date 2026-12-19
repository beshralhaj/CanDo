import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { strFromU8, unzipSync } from 'fflate';

import { READABLE, readExport, type ImportedTask, type ImportSource } from './importers';

export interface PickedImport {
  /** Display name of what was picked. */
  name: string;
  sources: ImportSource[];
  tasks: ImportedTask[];
  files: number;
  skipped: number;
}

/** Opens the system file picker. Returns null if the user cancels. */
export async function pickExport(): Promise<PickedImport | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: true });
  if (result.canceled || result.assets.length === 0) return null;
  const entries: { name: string; text: string }[] = [];
  for (const asset of result.assets) {
    const file = new File(asset.uri);
    if (/\.zip$/i.test(asset.name)) {
      const unzipped = unzipSync(await file.bytes());
      for (const [path, data] of Object.entries(unzipped)) {
        if (READABLE.test(path)) entries.push({ name: path, text: strFromU8(data) });
      }
    } else {
      entries.push({ name: asset.name, text: await file.text() });
    }
  }
  return { name: result.assets.map((a) => a.name).join(', '), ...readExport(entries) };
}
