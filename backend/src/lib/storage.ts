import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config';

// Local-disk storage. An S3/MinIO adapter with the same three functions can replace it later.
const root = path.resolve(config.STORAGE_DIR);

function safeJoin(key: string): string {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep) && full !== root) {
    throw new Error(`Storage key escapes root: ${key}`);
  }
  return full;
}

export const storage = {
  async put(key: string, data: Buffer) {
    const full = safeJoin(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
  },
  async get(key: string): Promise<Buffer> {
    return fs.readFile(safeJoin(key));
  },
  async remove(key: string) {
    await fs.rm(safeJoin(key), { force: true });
  },
};
