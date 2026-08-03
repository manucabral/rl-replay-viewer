import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  getLastFolderHandle,
  saveLastFolderHandle,
} from "../../lib/handleStore";
import { warmReplayWorker } from "../../lib/parseReplay";
import { deleteCachedReplay, replayCacheKey } from "../../lib/replayCache";
import {
  readReplayLibraryItems,
  removeReplayLibraryItem,
  renameReplayLibraryItem,
  saveReplayLibraryItems,
} from "../../lib/replayLibraryStore";
import {
  isReplayFile,
  mergeReplayItems,
  replayItemFromFile,
  replayItemFromHandle,
} from "../../lib/replays";
import type { ReplayListItem } from "../../types";

interface UseReplayLibraryOptions {
  selectedId: string | null;
  onSelect: (item: ReplayListItem) => void;
  onRemoveSelected: () => void;
}

export function useReplayLibrary({
  selectedId,
  onSelect,
  onRemoveSelected,
}: UseReplayLibraryOptions) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<ReplayListItem[]>([]);
  const [lastFolderName, setLastFolderName] = useState<string | null>(null);
  const folderSupported = typeof window.showDirectoryPicker === "function";

  const addFiles = useCallback(
    (files: File[]) => {
      const replayFiles = files.filter(isReplayFile);
      if (!replayFiles.length) return;
      warmReplayWorker();
      const incoming = replayFiles.map(replayItemFromFile);
      setItems((current) => mergeReplayItems(current, incoming));
      void saveReplayLibraryItems(incoming);
      onSelect(incoming[0]);
    },
    [onSelect],
  );

  const loadFolderContents = useCallback(
    async (directory: FileSystemDirectoryHandle) => {
      const discovered: ReplayListItem[] = [];
      for await (const [, handle] of directory.entries()) {
        if (handle.kind !== "file") continue;
        const item = await replayItemFromHandle(handle as FileSystemFileHandle);
        if (item) discovered.push(item);
      }
      startTransition(() => {
        setItems((current) => mergeReplayItems(current, discovered));
      });
      void saveReplayLibraryItems(discovered);
      if (discovered.length) {
        let newest = discovered[0];
        for (const item of discovered) {
          if (item.lastModified > newest.lastModified) newest = item;
        }
        onSelect(newest);
      }
    },
    [onSelect],
  );

  const openFolder = useCallback(async () => {
    warmReplayWorker();
    if (!window.showDirectoryPicker) {
      inputRef.current?.click();
      return;
    }
    try {
      const directory = await window.showDirectoryPicker({
        id: "rocket-league-replays",
        mode: "read",
      });
      await loadFolderContents(directory);
      setLastFolderName(directory.name);
      void saveLastFolderHandle(directory);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not open the folder", error);
    }
  }, [loadFolderContents]);

  const openFiles = useCallback(() => {
    warmReplayWorker();
    inputRef.current?.click();
  }, []);

  const reopenLastFolder = useCallback(async () => {
    const stored = await getLastFolderHandle();
    if (!stored) return;
    try {
      const permission = stored.handle.queryPermission
        ? await stored.handle.queryPermission({ mode: "read" })
        : "granted";
      const granted =
        permission === "granted" ||
        (stored.handle.requestPermission
          ? (await stored.handle.requestPermission({ mode: "read" })) ===
            "granted"
          : false);
      if (!granted) return;
      await loadFolderContents(stored.handle);
      setLastFolderName(stored.handle.name);
    } catch (error) {
      console.error("Could not reopen the last folder", error);
    }
  }, [loadFolderContents]);

  const removeReplay = useCallback(
    (id: string) => {
      setItems((current) => current.filter((item) => item.id !== id));
      void removeReplayLibraryItem(id);
      void deleteCachedReplay(replayCacheKey(id));
      if (id === selectedId) onRemoveSelected();
    },
    [onRemoveSelected, selectedId],
  );

  const renameReplay = useCallback((id: string, title: string) => {
    const normalized = title.trim().slice(0, 80);
    setItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, title: normalized || undefined } : item,
      ),
    );
    void renameReplayLibraryItem(id, normalized);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void readReplayLibraryItems().then((storedItems) => {
      if (cancelled || storedItems.length === 0) return;
      startTransition(() => {
        setItems((current) => mergeReplayItems(current, storedItems));
      });
    });
    void getLastFolderHandle().then((stored) => {
      if (!cancelled && stored) setLastFolderName(stored.name);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    items,
    inputRef,
    lastFolderName,
    folderSupported,
    addFiles,
    openFiles,
    openFolder,
    reopenLastFolder,
    removeReplay,
    renameReplay,
  };
}
