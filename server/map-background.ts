import { open } from 'node:fs/promises';
import { constants } from 'node:fs';

const MAX_BYTES = 2 * 1024 * 1024;

/** Charge un fond régional local, jamais un fichier ni une URL choisis par une requête. */
export async function loadFvgBackground(path?: string): Promise<Buffer | null> {
  if (!path) return null;
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const metadata = await file.stat();
      if (!metadata.isFile() || metadata.size < 1 || metadata.size > MAX_BYTES) return null;
      const buffer = Buffer.alloc(metadata.size + 1);
      let total = 0;
      while (total < buffer.length) {
        const { bytesRead } = await file.read(buffer, total, buffer.length - total, total);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total !== metadata.size) return null;
      const body = buffer.subarray(0, total);
      const data = JSON.parse(body.toString('utf8'));
      if (
        data?.type !== 'FeatureCollection' ||
        !Array.isArray(data.features) ||
        data.features.length < 1 ||
        data.features.length > 6000
      )
        return null;
      return body;
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}
