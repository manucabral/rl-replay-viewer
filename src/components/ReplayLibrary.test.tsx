import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReplayLibrary } from "./ReplayLibrary";
import { replayItemFromFile } from "../lib/replays";

describe("ReplayLibrary", () => {
  it("edits an analysis title without changing the replay identity", () => {
    const item = replayItemFromFile(
      new File([new Uint8Array([1])], "original.replay", { lastModified: 10 }),
    );
    const onRename = vi.fn();
    render(
      <ReplayLibrary
        items={[item]}
        selectedId={item.id}
        folderSupported
        onOpenFolder={vi.fn()}
        onOpenFiles={vi.fn()}
        onSelect={vi.fn()}
        onRename={onRename}
        onRemove={vi.fn()}
        preloadStates={{}}
        collapsed={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /edit title/i }));
    const input = screen.getByLabelText("Analysis title");
    fireEvent.change(input, { target: { value: "Mi análisis replay" } });
    fireEvent.click(screen.getByRole("button", { name: "SAVE" }));

    expect(onRename).toHaveBeenCalledWith(item.id, "Mi análisis replay");
  });
});
