import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteCachedReplay,
  getCachedReplayBuffers,
  hasCachedReplay,
  replayCacheKey,
  setCachedReplayBuffers,
} from "./replayCache";

const DATABASE_NAME = "replay-cast-cache";
const STORE_NAME = "parsed-replays";

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const deletion = indexedDB.deleteDatabase(DATABASE_NAME);
    deletion.onsuccess = () => resolve();
    deletion.onerror = () => reject(deletion.error);
  });
}

function serialized(seed: number) {
  return {
    replayBuffer: new Uint8Array([seed]).buffer,
    motionBuffer: new Uint8Array([seed + 1]).buffer,
    motionDescriptorBuffer: new Uint8Array([seed + 2]).buffer,
  };
}

describe("replay cache", () => {
  beforeEach(async () => {
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("IDBKeyRange", IDBKeyRange);
    await deleteDatabase();
  });

  it("versions stable replay identities", () => {
    expect(replayCacheKey("match.replay:1024:42")).toBe(
      "18:match.replay:1024:42",
    );
  });

  it("creates a new database and persists real buffers", async () => {
    const key = replayCacheKey("fresh");
    await setCachedReplayBuffers(key, serialized(1));

    expect(await hasCachedReplay(key)).toBe(true);
    expect(await getCachedReplayBuffers(key)).toEqual(serialized(1));
  });

  it("deletes a cached replay when it leaves the library", async () => {
    const key = replayCacheKey("delete-me");
    await setCachedReplayBuffers(key, serialized(2));
    await deleteCachedReplay(key);
    expect(await hasCachedReplay(key)).toBe(false);
  });

  it("migrates v1 when the replay store already exists", async () => {
    const openV1 = indexedDB.open(DATABASE_NAME, 1);
    openV1.onupgradeneeded = () => {
      openV1.result.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    const oldDatabase = await request(openV1);
    oldDatabase.close();

    const key = replayCacheKey("migrated");
    await setCachedReplayBuffers(key, serialized(4));

    expect(await getCachedReplayBuffers(key)).toEqual(serialized(4));
    const openV2 = await request(indexedDB.open(DATABASE_NAME, 2));
    expect(
      openV2.transaction(STORE_NAME).objectStore(STORE_NAME).indexNames,
    ).toContain("cachedAt");
    openV2.close();
  });

  it("trims persisted entries to the three newest records", async () => {
    for (let index = 0; index < 5; index += 1) {
      await setCachedReplayBuffers(replayCacheKey(`entry-${index}`), serialized(index));
    }

    const database = await request(indexedDB.open(DATABASE_NAME, 2));
    const count = await request(
      database.transaction(STORE_NAME).objectStore(STORE_NAME).count(),
    );
    database.close();
    expect(count).toBe(3);
  });
});
