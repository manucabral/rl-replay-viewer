const DATABASE_NAME = "replay-cast-handles";
const DATABASE_VERSION = 1;
const STORE_NAME = "last-folder";
const RECORD_KEY = "last";

interface StoredFolderRecord {
  key: string;
  handle: FileSystemDirectoryHandle;
  name: string;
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

async function openHandleStore(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
  };
  return requestResult(request);
}

export async function saveLastFolderHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  let database: IDBDatabase | null = null;
  try {
    database = await openHandleStore();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({
      key: RECORD_KEY,
      handle,
      name: handle.name,
    } satisfies StoredFolderRecord);
    await transactionDone(transaction);
  } catch {
    // Persisting the handle is a convenience, never a requirement.
  } finally {
    database?.close();
  }
}

export async function getLastFolderHandle(): Promise<{
  handle: FileSystemDirectoryHandle;
  name: string;
} | null> {
  if (!("indexedDB" in globalThis)) return null;
  try {
    const database = await openHandleStore();
    const transaction = database.transaction(STORE_NAME, "readonly");
    const record = (await requestResult(
      transaction.objectStore(STORE_NAME).get(RECORD_KEY),
    )) as StoredFolderRecord | undefined;
    await transactionDone(transaction);
    database.close();
    if (!record?.handle) return null;
    return { handle: record.handle, name: record.name };
  } catch {
    return null;
  }
}

export async function clearLastFolderHandle(): Promise<void> {
  if (!("indexedDB" in globalThis)) return;
  let database: IDBDatabase | null = null;
  try {
    database = await openHandleStore();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(RECORD_KEY);
    await transactionDone(transaction);
  } catch {
    // Nothing to clean up if the store never existed.
  } finally {
    database?.close();
  }
}
