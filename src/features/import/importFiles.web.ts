import * as DocumentPicker from 'expo-document-picker';
import { strFromU8, unzipSync } from 'fflate';

import { READABLE, readExport } from './importers';
import type { PickedImport } from './importFiles';
import { readPickedBytes, readPickedText } from './webFiles';

/** Desktop: the same as the phone version, reading the picked files straight from the browser. */
export async function pickExport(): Promise<PickedImport | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true });
  if (result.canceled || result.assets.length === 0) return null;
  const entries: { name: string; text: string }[] = [];
  for (const asset of result.assets) {
    if (/\.zip$/i.test(asset.name)) {
      const unzipped = unzipSync(await readPickedBytes(asset));
      for (const [path, data] of Object.entries(unzipped)) {
        if (READABLE.test(path)) entries.push({ name: path, text: strFromU8(data) });
      }
    } else {
      entries.push({ name: asset.name, text: await readPickedText(asset) });
    }
  }
  return { name: result.assets.map((a) => a.name).join(', '), ...readExport(entries) };
}
