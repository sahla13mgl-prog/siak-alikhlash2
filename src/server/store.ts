import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getStore } from '@netlify/blobs';
import { isServerlessRuntime } from './netlifyUtils.ts';
import { createInitialSeedDatabase, type PersistedDatabase } from './seedData.ts';

const BLOBS_STORE_NAME = 'siak-al-ikhlash-db';
const BLOBS_KEY = 'database';

let dbCache: PersistedDatabase | null = null;
let hasBlobWriteInContainer = false;
let writeQueue: Promise<void> = Promise.resolve();
let initPromise: Promise<PersistedDatabase> | null = null;

function getLocalPaths(): { dataDir: string; dbFile: string } {
  const dataDir = isServerlessRuntime()
    ? path.join('/tmp', 'siak-data')
    : path.resolve(process.cwd(), 'data');
  return {
    dataDir,
    dbFile: path.join(dataDir, 'siak-db.json'),
  };
}

export function isNetlifyBlobsConfigured(): boolean {
  return Boolean(
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext ||
      process.env.NETLIFY_BLOBS_CONTEXT
  );
}

function normalizePersistedDb(db: PersistedDatabase): { db: PersistedDatabase; mutated: boolean } {
  let mutated = false;
  if (!Array.isArray(db.recurringRules)) {
    db.recurringRules = [];
    mutated = true;
  }
  if (!db.internalSessionSecret || db.internalSessionSecret.length < 32) {
    db.internalSessionSecret = crypto.randomBytes(32).toString('hex');
    mutated = true;
  }
  if (typeof db._blobRevision !== 'number' || !Number.isFinite(db._blobRevision)) {
    db._blobRevision = 1;
    mutated = true;
  }
  return { db, mutated };
}

function isValidPersistedDb(candidate: unknown): candidate is PersistedDatabase {
  if (!candidate || typeof candidate !== 'object') return false;
  const parsed = candidate as Partial<PersistedDatabase>;
  return Boolean(parsed.schoolProfile && Array.isArray(parsed.storedUsers));
}

function ensureLoadedLocal(): PersistedDatabase {
  if (dbCache) {
    return dbCache;
  }
  const { dataDir, dbFile } = getLocalPaths();
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(dbFile)) {
    try {
      const raw = fs.readFileSync(dbFile, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (isValidPersistedDb(parsed)) {
        const { db, mutated } = normalizePersistedDb(parsed);
        dbCache = db;
        if (mutated) {
          persistLocalSync(db);
        }
        return dbCache;
      }
    } catch (err) {
      console.error('Failed to parse persisted database, initializing fresh seed:', err);
    }
  }

  const fresh = normalizePersistedDb(createInitialSeedDatabase()).db;
  dbCache = fresh;
  persistLocalSync(fresh);
  return dbCache;
}

function persistLocalSync(state: PersistedDatabase): void {
  const { dataDir, dbFile } = getLocalPaths();
  fs.mkdirSync(dataDir, { recursive: true });
  const tmpFile = `${dbFile}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, dbFile);
}

async function loadFromNetlifyBlobs(): Promise<PersistedDatabase> {
  // Note: connectLambda() only configures `edgeURL` (not `uncachedEdgeURL`), so
  // we must use default consistency instead of `consistency: 'strong'`.
  const store = getStore(BLOBS_STORE_NAME);
  let existing: unknown = null;
  try {
    existing = await store.get(BLOBS_KEY, { type: 'json' });
  } catch (err) {
    if (dbCache) {
      console.warn('Transient error reading Netlify Blobs; keeping warm cache:', err);
      return dbCache;
    }
    throw err;
  }

  if (isValidPersistedDb(existing)) {
    const { db, mutated } = normalizePersistedDb(existing);
    if (dbCache && (dbCache._blobRevision ?? 0) > (db._blobRevision ?? 0)) {
      return dbCache;
    }
    dbCache = db;
    if (mutated) {
      await store.setJSON(BLOBS_KEY, db);
    }
    return dbCache;
  }

  if (existing === null && dbCache && hasBlobWriteInContainer) {
    return dbCache;
  }

  const fresh = normalizePersistedDb(createInitialSeedDatabase()).db;
  const writeRes = await store.setJSON(BLOBS_KEY, fresh, { onlyIfNew: true });
  hasBlobWriteInContainer = true;
  if (!writeRes.modified) {
    const raced = (await store.get(BLOBS_KEY, { type: 'json' })) as unknown;
    if (isValidPersistedDb(raced)) {
      const { db } = normalizePersistedDb(raced);
      dbCache = db;
      return dbCache;
    }
  }
  dbCache = fresh;
  return dbCache;
}

async function persistDatabase(state: PersistedDatabase): Promise<void> {
  if (isNetlifyBlobsConfigured()) {
    const store = getStore(BLOBS_STORE_NAME);
    await store.setJSON(BLOBS_KEY, state);
    hasBlobWriteInContainer = true;
    return;
  }
  persistLocalSync(state);
}

export async function ensureStoreReady(options?: { refreshFromBlobs?: boolean }): Promise<PersistedDatabase> {
  if (isNetlifyBlobsConfigured()) {
    if (!dbCache || options?.refreshFromBlobs) {
      if (!initPromise || options?.refreshFromBlobs) {
        initPromise = loadFromNetlifyBlobs().finally(() => {
          initPromise = null;
        });
      }
      return initPromise;
    }
    return dbCache;
  }
  return ensureLoadedLocal();
}

export function getDbSnapshot(): PersistedDatabase {
  return ensureLoadedLocal();
}

export async function withStoreTransaction<T>(
  fn: (db: PersistedDatabase) => T | Promise<T>
): Promise<T> {
  let result!: T;
  const task = writeQueue.then(async () => {
    const db = isNetlifyBlobsConfigured()
      ? await loadFromNetlifyBlobs()
      : ensureLoadedLocal();
    const cloned = structuredClone(db);
    normalizePersistedDb(cloned);
    result = await fn(cloned);
    cloned.settings.whatsappCloudConfigured = Boolean(
      process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    cloned._blobRevision = (cloned._blobRevision ?? 1) + 1;
    dbCache = cloned;
    await persistDatabase(cloned);
  });
  writeQueue = task.catch((err) => {
    console.error('Store transaction failed:', err);
  });
  await task;
  return result;
}

export function resetDatabaseToSeed(): Promise<PersistedDatabase> {
  return withStoreTransaction((db) => {
    const preservedSecret = db.internalSessionSecret || crypto.randomBytes(32).toString('hex');
    const nextRevision = (db._blobRevision ?? 1) + 1;
    const fresh = createInitialSeedDatabase();
    fresh.internalSessionSecret = preservedSecret;
    fresh._blobRevision = nextRevision;
    Object.assign(db, fresh);
    return structuredClone(db);
  });
}

export function replaceDatabaseFromBackup(backup: PersistedDatabase): Promise<void> {
  return withStoreTransaction((db) => {
    const preservedSecret = db.internalSessionSecret;
    const nextRevision = (db._blobRevision ?? 1) + 1;
    Object.assign(db, backup);
    if (!Array.isArray(db.recurringRules)) {
      db.recurringRules = [];
    }
    if (!db.internalSessionSecret) {
      db.internalSessionSecret = preservedSecret || crypto.randomBytes(32).toString('hex');
    }
    db._blobRevision = nextRevision;
  });
}
