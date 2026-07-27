import { memo, useMemo, useState } from "react";
import type { ReplayListItem } from "../types";
import { formatBytes, formatReplayDate } from "../lib/replays";
import { ChevronIcon, CloseIcon, FileIcon, FolderIcon, UploadIcon } from "./Icons";

interface ReplayLibraryProps {
  items: ReplayListItem[];
  selectedId: string | null;
  folderSupported: boolean;
  onOpenFolder: () => void;
  onOpenFiles: () => void;
  onSelect: (item: ReplayListItem) => void;
  onRemove: (id: string) => void;
  preloadStates: Record<string, "preloading" | "ready" | "error">;
  collapsed: boolean;
}

export const ReplayLibrary = memo(function ReplayLibrary({
  items,
  selectedId,
  folderSupported,
  onOpenFolder,
  onOpenFiles,
  onSelect,
  onRemove,
  preloadStates,
  collapsed,
}: ReplayLibraryProps) {
  const [query, setQuery] = useState("");
  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((item) => item.name.toLowerCase().includes(normalized));
  }, [items, query]);

  return (
    <aside
      id="replay-library"
      className="library-panel"
      aria-label="Replay library"
      aria-hidden={collapsed}
      inert={collapsed ? true : undefined}
    >
      <div className="library-brand">
        <div>
          <p className="eyebrow">LOCAL REPLAY SYSTEM</p>
          <h1>RL REPLAY VIEWER</h1>
        </div>
      </div>

      <div className="library-actions">
        <button className="action-button action-button--primary" onClick={onOpenFiles}>
          <UploadIcon />
          Open replay
        </button>
        <button
          className="action-button"
          onClick={onOpenFolder}
          disabled={!folderSupported}
          title={
            folderSupported
              ? "Open a folder of replays"
              : "Folder picker requires Chrome or Edge"
          }
        >
          <FolderIcon />
          Open folder
        </button>
      </div>

      <div className="library-section-heading">
        <span>REPLAYS</span>
        <span className="count-chip">{items.length.toString().padStart(2, "0")}</span>
      </div>

      {items.length > 4 ? (
        <label className="library-search">
          <span className="sr-only">Search replays</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by name…"
          />
          <ChevronIcon />
        </label>
      ) : null}

      <div className="replay-list" role="list">
        {filteredItems.length ? (
          filteredItems.map((item, index) => {
            const isSelected = item.id === selectedId;
            return (
              <div
                className={`replay-list-item${isSelected ? " is-selected" : ""}`}
                key={item.id}
                role="listitem"
              >
                <button className="replay-select" onClick={() => onSelect(item)}>
                  <span className="replay-index">
                    {(index + 1).toString().padStart(2, "0")}
                  </span>
                  <span className="replay-file-icon">
                    <FileIcon />
                  </span>
                  <span className="replay-copy">
                    <strong>
                      {formatReplayDate(item.lastModified)} ·{" "}
                      {formatBytes(item.size)}
                      {preloadStates[item.id] &&
                      preloadStates[item.id] !== "error" ? (
                        <i
                          className={`preload-state preload-state--${preloadStates[item.id]}`}
                        >
                          {preloadStates[item.id] === "ready"
                            ? "READY"
                            : "PRELOAD"}
                        </i>
                      ) : null}
                    </strong>
                    <small title="Replay ID">
                      {item.name.replace(/\.replay$/i, "")}
                    </small>
                  </span>
                </button>
                <button
                  className="replay-remove"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => onRemove(item.id)}
                >
                  <CloseIcon />
                </button>
              </div>
            );
          })
        ) : (
          <div className="library-empty">
            <FileIcon />
            <p>{items.length ? "No matches" : "No replays yet"}</p>
            <span>Drag one into the viewer to get started.</span>
          </div>
        )}
      </div>

      <div className="privacy-note">
        <span className="privacy-pulse" />
        <div>
          <strong>Private processing</strong>
          <small>No file ever leaves your device</small>
        </div>
      </div>
    </aside>
  );
});
