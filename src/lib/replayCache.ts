import {
  serializeReplayForCache,
  type ParsedReplayLoadResult,
  type SerializedReplayLoadResult,
} from "./parseReplay";
import type { ReplayAnalysisDataset } from "./binaryMotion";

const DATABASE_NAME = "replay-cast-cache";
const DATABASE_VERSION = 2;
const STORE_NAME = "parsed-replays";
const CACHE_FORMAT_VERSION = 18;
const MAX_CACHE_ENTRIES = 3;
const MAX_CACHE_BYTES = 256 * 1024 * 1024;
const INDEXED_DB_TIMEOUT_MS = 5_000;

interface CachedReplayRecord extends SerializedReplayLoadResult {
  key: string;
  cachedAt: number;
  formatVersion: number;
  byteSize?: number;
}

function analysisDatasetBytes(dataset?: ReplayAnalysisDataset): number {
  if (!dataset) return 0;
  return (
    dataset.ball.byteLength +
    dataset.players.reduce(
      (total, player) => total + player.samples.byteLength,
      0,
    )
  );
}

function replayRecordBytes(record: SerializedReplayLoadResult): number {
  return (
    record.replayBuffer.byteLength +
    record.motionBuffer.byteLength +
    record.motionDescriptorBuffer.byteLength +
    analysisDatasetBytes(record.analysisDataset)
  );
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("IndexedDB request timed out."));
    }, INDEXED_DB_TIMEOUT_MS);
    request.onsuccess = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      reject(request.error);
    };
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = globalThis.setTimeout(() => {
      try {
        transaction.abort();
      } catch {
        // The transaction may have completed between the timer and abort.
      }
      finish(new Error("IndexedDB transaction timed out."));
    }, INDEXED_DB_TIMEOUT_MS);
    transaction.oncomplete = () => finish();
    transaction.onerror = () => finish(transaction.error);
    transaction.onabort = () => finish(transaction.error ?? new Error("IndexedDB transaction aborted."));
  });
}

async function openReplayCache(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    const store = database.objectStoreNames.contains(STORE_NAME)
      ? request.transaction!.objectStore(STORE_NAME)
      : database.createObjectStore(STORE_NAME, { keyPath: "key" });
    if (!store.indexNames.contains("cachedAt")) {
      store.createIndex("cachedAt", "cachedAt");
    }
  };
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (database?: IDBDatabase, error?: unknown) => {
      if (settled) {
        database?.close();
        return;
      }
      settled = true;
      globalThis.clearTimeout(timer);
      if (database) {
        database.onversionchange = () => database.close();
        resolve(database);
      } else {
        reject(error ?? new Error("Could not open the replay cache."));
      }
    };
    const timer = globalThis.setTimeout(
      () => finish(undefined, new Error("Opening IndexedDB timed out.")),
      INDEXED_DB_TIMEOUT_MS,
    );
    request.onsuccess = () => finish(request.result);
    request.onerror = () => finish(undefined, request.error);
    request.onblocked = () =>
      finish(undefined, new Error("Replay cache migration is blocked by another tab."));
  });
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
      analysisDataset: record.analysisDataset,
    };
  } catch {
    return null;
  }
}

export async function deleteCachedReplay(key: string): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  let database: IDBDatabase | null = null;
  try {
    database = await openReplayCache();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(key);
    await transactionDone(transaction);
  } catch {
    // Cache deletion is best-effort.
  } finally {
    database?.close();
  }
}

async function trimReplayCache(database: IDBDatabase): Promise<void> {
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  const records = (await requestResult(
    store.index("cachedAt").getAll(),
  )) as CachedReplayRecord[];
  let totalBytes = records.reduce(
    (total, record) =>
      total + (record.byteSize ?? replayRecordBytes(record)),
    0,
  );
  while (
    records.length > MAX_CACHE_ENTRIES ||
    (records.length > 1 && totalBytes > MAX_CACHE_BYTES)
  ) {
    const record = records.shift();
    if (!record) break;
    totalBytes -= record.byteSize ?? replayRecordBytes(record);
    store.delete(record.key);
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
      byteSize: replayRecordBytes(serialized),
      replayBuffer: serialized.replayBuffer,
      motionBuffer: serialized.motionBuffer,
      motionDescriptorBuffer: serialized.motionDescriptorBuffer,
      analysisDataset: serialized.analysisDataset,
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
  parsed: ParsedReplayLoadResult,
): void {
  const write = () =>
    void setCachedReplayBuffers(key, serializeReplayForCache(parsed));
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(write, { timeout: 4000 });
  } else {
    globalThis.setTimeout(write, 0);
  }
}
