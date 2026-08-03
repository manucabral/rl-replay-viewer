import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useWorkspaceLayout } from "./useWorkspaceLayout";

describe("useWorkspaceLayout", () => {
  beforeEach(() => localStorage.clear());

  it("keeps analysis and breakpoints mutually exclusive", () => {
    const { result } = renderHook(() =>
      useWorkspaceLayout({
        hasSession: true,
        loadStatus: "ready",
        selectedId: "replay-a",
      }),
    );

    act(() => result.current.toggleAnalysis());
    expect(result.current.inspector).toBe("analysis");

    act(() => result.current.toggleBreakpoints());
    expect(result.current.inspector).toBe("breakpoints");

    act(() => result.current.toggleBreakpoints());
    expect(result.current.inspector).toBe("closed");
  });

  it("closes the inspector when the replay session disappears", () => {
    const { result, rerender } = renderHook(
      ({ hasSession }) =>
        useWorkspaceLayout({
          hasSession,
          loadStatus: hasSession ? "ready" : "idle",
          selectedId: hasSession ? "replay-a" : null,
        }),
      { initialProps: { hasSession: true } },
    );
    act(() => result.current.toggleAnalysis());
    rerender({ hasSession: false });
    expect(result.current.inspector).toBe("closed");
    expect(result.current.libraryOpen).toBe(true);
  });
});
