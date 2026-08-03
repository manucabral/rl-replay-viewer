import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  readReplayLibraryItems,
  removeReplayLibraryItem,
  renameReplayLibraryItem,
  saveReplayLibraryItems,
} from "./replayLibraryStore";
import { replayItemFromFile } from "./replays";

const DATABASE_NAME = "replay-cast-library";

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const deletion = indexedDB.deleteDatabase(DATABASE_NAME);
    deletion.onsuccess = () => resolve();
    deletion.onerror = () => reject(deletion.error);
  });
}

function readFile(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

describe("replay library store", () => {
  beforeEach(async () => {
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("IDBKeyRange", IDBKeyRange);
    await deleteDatabase();
  });

  it("persists and restores the original replay file", async () => {
    const original = new File([new Uint8Array([1, 2, 3, 4])], "match.replay", {
      lastModified: 1234,
    });
    const item = replayItemFromFile(original);

    await saveReplayLibraryItems([item]);
    const restored = await readReplayLibraryItems();

    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      id: item.id,
      name: "match.replay",
      size: 4,
      lastModified: 1234,
      source: { kind: "file" },
    });
    if (restored[0].source.kind !== "file") throw new Error("Expected file");
    expect(new Uint8Array(await readFile(restored[0].source.file))).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );
  });

  it("serializes removal after a pending save", async () => {
    const item = replayItemFromFile(
      new File([new Uint8Array([7])], "remove.replay", { lastModified: 7 }),
    );

    const saving = saveReplayLibraryItems([item]);
    const removing = removeReplayLibraryItem(item.id);
    await Promise.all([saving, removing]);

    expect(await readReplayLibraryItems()).toEqual([]);
  });

  it("persists an editable analysis title without changing the file name", async () => {
    const item = replayItemFromFile(
      new File([new Uint8Array([9])], "original.replay", { lastModified: 9 }),
    );
    await saveReplayLibraryItems([item]);
    await renameReplayLibraryItem(item.id, "  Mi análisis replay  ");
    await saveReplayLibraryItems([item]);

    const [restored] = await readReplayLibraryItems();
    expect(restored.title).toBe("Mi análisis replay");
    expect(restored.name).toBe("original.replay");
  });
});
