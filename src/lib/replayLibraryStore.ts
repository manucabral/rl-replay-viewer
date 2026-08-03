import type { ReplayListItem } from "../types";

const DATABASE_NAME = "replay-cast-library";
const DATABASE_VERSION = 3;
const STORE_NAME = "replay-files";
const MAX_SAVED_REPLAYS = 25;
const MAX_SAVED_BYTES = 512 * 1024 * 1024;
const INDEXED_DB_TIMEOUT_MS = 5_000;

interface StoredReplayRecord {
  id: string;
  name: string;
  title?: string;
  size: number;
  lastModified: number;
  savedAt: number;
  mimeType: string;
  data: ArrayBuffer;
}

let mutationQueue: Promise<void> = Promise.resolve();
let persistenceRequested = false;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(
      () => reject(new Error("IndexedDB request timed out.")),
      INDEXED_DB_TIMEOUT_MS,
    );
    request.onsuccess = () => {
      globalThis.clearTimeout(timer);
      resolve(request.result);
    };
    request.onerror = () => {
      globalThis.clearTimeout(timer);
      reject(request.error);
    };
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      try {
        transaction.abort();
      } catch {
        // It may have completed between the timeout and abort.
      }
      reject(new Error("IndexedDB transaction timed out."));
    }, INDEXED_DB_TIMEOUT_MS);
    const finish = (error?: unknown) => {
      globalThis.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    transaction.oncomplete = () => finish();
    transaction.onerror = () => finish(transaction.error);
    transaction.onabort = () =>
      finish(transaction.error ?? new Error("IndexedDB transaction aborted."));
  });
}

async function openLibrary(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    const store = database.objectStoreNames.contains(STORE_NAME)
      ? request.transaction!.objectStore(STORE_NAME)
      : database.createObjectStore(STORE_NAME, { keyPath: "id" });
    if (!store.indexNames.contains("savedAt")) {
      store.createIndex("savedAt", "savedAt");
    }
  };
  const database = await requestResult(request);
  database.onversionchange = () => database.close();
  return database;
}

function enqueueMutation(operation: () => Promise<void>): Promise<void> {
  const result = mutationQueue.then(operation, operation);
  mutationQueue = result.catch(() => {});
  return result;
}

async function fileForItem(item: ReplayListItem): Promise<File> {
  return item.source.kind === "file"
    ? item.source.file
    : item.source.handle.getFile();
}

function fileArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

async function trimLibrary(database: IDBDatabase): Promise<void> {
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  const records = (await requestResult(
    store.index("savedAt").getAll(),
  )) as StoredReplayRecord[];
  let totalBytes = records.reduce((total, record) => total + record.size, 0);
  while (
    records.length > MAX_SAVED_REPLAYS ||
    (records.length > 1 && totalBytes > MAX_SAVED_BYTES)
  ) {
    const oldest = records.shift();
    if (!oldest) break;
    totalBytes -= oldest.size;
    store.delete(oldest.id);
  }
  await transactionDone(transaction);
}

export async function saveReplayLibraryItems(
  items: ReplayListItem[],
): Promise<void> {
  if (!("indexedDB" in globalThis) || items.length === 0) return;
  if (!persistenceRequested) {
    persistenceRequested = true;
    void navigator.storage?.persist?.().catch(() => false);
  }
  try {
    await enqueueMutation(async () => {
      const records: StoredReplayRecord[] = [];
      let pendingBytes = 0;
      const candidates = [...items]
        .sort((left, right) => right.lastModified - left.lastModified)
        .slice(0, MAX_SAVED_REPLAYS);
      for (const item of candidates) {
        if (records.length > 0 && pendingBytes + item.size > MAX_SAVED_BYTES) {
          continue;
        }
        const file = await fileForItem(item);
        records.push({
          id: item.id,
          name: item.name,
          title: item.title,
          size: item.size,
          lastModified: item.lastModified,
          savedAt: Date.now(),
          mimeType: file.type || "application/octet-stream",
          data: await fileArrayBuffer(file),
        });
        pendingBytes += item.size;
      }
      const database = await openLibrary();
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);
        for (const record of records) {
          if (!record.title) {
            const existing = (await requestResult(
              store.get(record.id),
            )) as StoredReplayRecord | undefined;
            record.title = existing?.title;
          }
          store.put(record);
        }
        await transactionDone(transaction);
        await trimLibrary(database);
      } finally {
        database.close();
      }
    });
  } catch {
    // Quota/private-mode failures must not prevent opening the replay now.
  }
}

export async function readReplayLibraryItems(): Promise<ReplayListItem[]> {
  if (!("indexedDB" in globalThis)) return [];
  try {
    await mutationQueue;
    const database = await openLibrary();
    const transaction = database.transaction(STORE_NAME, "readonly");
    const records = (await requestResult(
      transaction.objectStore(STORE_NAME).getAll(),
    )) as StoredReplayRecord[];
    await transactionDone(transaction);
    database.close();
    return records
      .filter(
        (record) =>
          record.data &&
          typeof record.data.byteLength === "number" &&
          record.size > 0 &&
          record.data.byteLength === record.size,
      )
      .map((record) => ({
        id: record.id,
        name: record.name,
        title: record.title,
        size: record.size,
        lastModified: record.lastModified,
        source: {
          kind: "file" as const,
          file: new File([record.data], record.name, {
            type: record.mimeType,
            lastModified: record.lastModified,
          }),
        },
      }))
      .sort((left, right) => right.lastModified - left.lastModified);
  } catch {
    return [];
  }
}

export async function removeReplayLibraryItem(id: string): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  try {
    await enqueueMutation(async () => {
      const database = await openLibrary();
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).delete(id);
        await transactionDone(transaction);
      } finally {
        database.close();
      }
    });
  } catch {
    // Removing from the visible library still succeeds when storage is absent.
  }
}

export async function renameReplayLibraryItem(
  id: string,
  title: string,
): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  const normalized = title.trim().slice(0, 80);
  try {
    await enqueueMutation(async () => {
      const database = await openLibrary();
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);
        const record = (await requestResult(
          store.get(id),
        )) as StoredReplayRecord | undefined;
        if (record) {
          if (normalized) record.title = normalized;
          else delete record.title;
          store.put(record);
        }
        await transactionDone(transaction);
      } finally {
        database.close();
      }
    });
  } catch {
    // The in-memory title remains usable when persistence is unavailable.
  }
}
