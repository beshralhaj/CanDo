import type { DocumentPickerAsset } from 'expo-document-picker';

/** Desktop / web helpers for files the user picks or saves. */

/** Saves `content` through the browser's download (the desktop app puts it in the Downloads folder). */
export function downloadFile(name: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function readPickedBytes(asset: DocumentPickerAsset): Promise<Uint8Array> {
  const buffer = asset.file ? await asset.file.arrayBuffer() : await (await fetch(asset.uri)).arrayBuffer();
  return new Uint8Array(buffer);
}

export async function readPickedText(asset: DocumentPickerAsset): Promise<string> {
  return asset.file ? asset.file.text() : (await fetch(asset.uri)).text();
}
