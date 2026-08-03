import { memo, useMemo, useState } from "react";
import type { ReplayListItem } from "../types";
import { formatBytes, formatReplayDate } from "../lib/replays";
import {
  ChevronIcon,
  CloseIcon,
  EditIcon,
  FileIcon,
  FolderIcon,
  UploadIcon,
} from "./Icons";

interface ReplayLibraryProps {
  items: ReplayListItem[];
  selectedId: string | null;
  folderSupported: boolean;
  onOpenFolder: () => void;
  onOpenFiles: () => void;
  onSelect: (item: ReplayListItem) => void;
  onRename: (id: string, title: string) => void;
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
  onRename,
  onRemove,
  preloadStates,
  collapsed,
}: ReplayLibraryProps) {
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(normalized) ||
        item.title?.toLowerCase().includes(normalized),
    );
  }, [items, query]);

  const beginRename = (item: ReplayListItem) => {
    setEditingId(item.id);
    setDraftTitle(item.title ?? item.name.replace(/\.replay$/i, ""));
  };

  const finishRename = () => {
    if (!editingId) return;
    onRename(editingId, draftTitle);
    setEditingId(null);
    setDraftTitle("");
  };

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
            const fileLabel = item.name.replace(/\.replay$/i, "");
            return (
              <div
                className={`replay-list-item${isSelected ? " is-selected" : ""}`}
                key={item.id}
                role="listitem"
              >
                {editingId === item.id ? (
                  <form
                    className="replay-title-editor"
                    onSubmit={(event) => {
                      event.preventDefault();
                      finishRename();
                    }}
                  >
                    <label htmlFor={`replay-title-${item.id}`}>
                      Analysis title
                    </label>
                    <input
                      id={`replay-title-${item.id}`}
                      autoFocus
                      maxLength={80}
                      value={draftTitle}
                      placeholder="Mi análisis replay"
                      onChange={(event) => setDraftTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== "Escape") return;
                        setEditingId(null);
                        setDraftTitle("");
                      }}
                    />
                    <button type="submit">SAVE</button>
                    <button
                      type="button"
                      aria-label="Cancel title editing"
                      onClick={() => {
                        setEditingId(null);
                        setDraftTitle("");
                      }}
                    >
                      <CloseIcon />
                    </button>
                  </form>
                ) : (
                  <>
                    <button className="replay-select" onClick={() => onSelect(item)}>
                  <span className="replay-index">
                    {(index + 1).toString().padStart(2, "0")}
                  </span>
                  <span className="replay-file-icon">
                    <FileIcon />
                  </span>
                  <span className="replay-copy">
                    <strong>
                      {item.title ?? fileLabel}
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
                    <small title={item.name}>
                      {formatReplayDate(item.lastModified)} · {formatBytes(item.size)}
                      {item.title ? ` · ${fileLabel}` : ""}
                    </small>
                  </span>
                </button>
                    <div className="replay-item-actions">
                      <button
                        className="replay-edit"
                        aria-label={`Edit title for ${item.title ?? item.name}`}
                        onClick={() => beginRename(item)}
                      >
                        <EditIcon />
                      </button>
                      <button
                        className="replay-remove"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => onRemove(item.id)}
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  </>
                )}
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
