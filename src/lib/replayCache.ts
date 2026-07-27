import type { SerializedReplayLoadResult } from "./parseReplay";

const DATABASE_NAME = "replay-cast-cache";
const DATABASE_VERSION = 1;
const STORE_NAME = "parsed-replays";
const CACHE_FORMAT_VERSION = 13;
const MAX_CACHE_ENTRIES = 3;

interface CachedReplayRecord extends SerializedReplayLoadResult {
  key: string;
  cachedAt: number;
  formatVersion: number;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function openReplayCache(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    const store = database.createObjectStore(STORE_NAME, { keyPath: "key" });
    store.createIndex("cachedAt", "cachedAt");
  };
  return requestResult(request);
}

export function replayCacheKey(replayId: string): string {
  return `${CACHE_FORMAT_VERSION}:${replayId}`;
}

export async function hasCachedReplay(key: string): Promise<boolean> {
  if (!("indexedDB" in globalThis)) return false;
  try {
    const database = await openReplayCache();
    const transaction = database.transaction(STORE_NAME, "readonly");
    const cachedKey = await requestResult(
      transaction.objectStore(STORE_NAME).getKey(key),
    );
    await transactionDone(transaction);
    database.close();
    return cachedKey !== undefined;
  } catch {
    return false;
  }
}

export async function getCachedReplayBuffers(
  key: string,
): Promise<SerializedReplayLoadResult | null> {
  if (!("indexedDB" in globalThis)) return null;
  try {
    const database = await openReplayCache();
    const transaction = database.transaction(STORE_NAME, "readonly");
    const record = (await requestResult(
      transaction.objectStore(STORE_NAME).get(key),
    )) as CachedReplayRecord | undefined;
    await transactionDone(transaction);
    database.close();
    if (
      !record ||
      record.formatVersion !== CACHE_FORMAT_VERSION ||
      !record.replayBuffer?.byteLength ||
      !record.motionBuffer?.byteLength ||
      !record.motionDescriptorBuffer?.byteLength
    ) {
      return null;
    }
    return {
      replayBuffer: record.replayBuffer,
      motionBuffer: record.motionBuffer,
      motionDescriptorBuffer: record.motionDescriptorBuffer,
    };
  } catch {
    return null;
  }
}

async function trimReplayCache(database: IDBDatabase): Promise<void> {
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  const keys = (await requestResult(store.index("cachedAt").getAllKeys())) as IDBValidKey[];
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CACHE_ENTRIES))) {
    store.delete(key);
  }
  await transactionDone(transaction);
}

export async function setCachedReplayBuffers(
  key: string,
  serialized: SerializedReplayLoadResult,
): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  let database: IDBDatabase | null = null;
  try {
    database = await openReplayCache();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({
      key,
      cachedAt: Date.now(),
      formatVersion: CACHE_FORMAT_VERSION,
      replayBuffer: serialized.replayBuffer,
      motionBuffer: serialized.motionBuffer,
      motionDescriptorBuffer: serialized.motionDescriptorBuffer,
    } satisfies CachedReplayRecord);
    await transactionDone(transaction);
    await trimReplayCache(database);
  } catch {
    // Cache failures (private mode, quota, unsupported structured clones) must
    // never prevent local replay playback.
  } finally {
    database?.close();
  }
}

export function scheduleReplayCacheWrite(
  key: string,
  serialized: SerializedReplayLoadResult,
): void {
  const write = () => void setCachedReplayBuffers(key, serialized);
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(write, { timeout: 4000 });
  } else {
    globalThis.setTimeout(write, 0);
  }
}
