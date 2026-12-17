import fs from 'node:fs';
import path from 'node:path';
import { createInitialSeedDatabase, type PersistedDatabase } from './seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'siak-db.json');

let dbCache: PersistedDatabase | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function ensureLoaded(): PersistedDatabase {
  if (dbCache) {
    return dbCache;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      if (parsed && parsed.schoolProfile && Array.isArray(parsed.storedUsers)) {
        if (!Array.isArray(parsed.recurringRules)) {
          parsed.recurringRules = [];
        }
        dbCache = parsed;
        return dbCache;
      }
    } catch (err) {
      console.error('Failed to parse persisted database, initializing fresh seed:', err);
    }
  }

  dbCache = createInitialSeedDatabase();
  persistSync(dbCache);
  return dbCache;
}

function persistSync(state: PersistedDatabase): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${DB_FILE}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function getDbSnapshot(): PersistedDatabase {
  return ensureLoaded();
}

export async function withStoreTransaction<T>(
  fn: (db: PersistedDatabase) => T | Promise<T>
): Promise<T> {
  let result!: T;
  const task = writeQueue.then(async () => {
    const db = ensureLoaded();
    const cloned = structuredClone(db);
    if (!Array.isArray(cloned.recurringRules)) {
      cloned.recurringRules = [];
    }
    result = await fn(cloned);
    cloned.settings.whatsappCloudConfigured = Boolean(
      process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    dbCache = cloned;
    persistSync(cloned);
  });
  writeQueue = task.catch((err) => {
    console.error('Store transaction failed:', err);
  });
  await task;
  return result;
}

export function resetDatabaseToSeed(): Promise<PersistedDatabase> {
  return withStoreTransaction(() => {
    const fresh = createInitialSeedDatabase();
    dbCache = fresh;
    persistSync(fresh);
    return fresh;
  });
}

export function replaceDatabaseFromBackup(backup: PersistedDatabase): Promise<void> {
  return withStoreTransaction((db) => {
    Object.assign(db, backup);
    if (!Array.isArray(db.recurringRules)) {
      db.recurringRules = [];
    }
  });
}
