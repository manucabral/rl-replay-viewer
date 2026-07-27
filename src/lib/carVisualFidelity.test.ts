import { describe, expect, it } from "vitest";
import { resolveCarVisual } from "./carVisualFidelity";

describe("resolveCarVisual", () => {
  it("marks a locally available body as exact", () => {
    expect(resolveCarVisual("Fennec", "Octane")).toEqual({
      fidelity: "exact",
      requestedName: "Fennec",
      renderedName: "Fennec",
      label: "EXACT MODEL",
    });
  });

  it("does not call a related body exact", () => {
    expect(resolveCarVisual("Octane ZSR", "Octane")).toMatchObject({
      fidelity: "family",
      renderedName: "Octane",
    });
  });

  it("reports hitbox fallback for an unavailable body", () => {
    expect(resolveCarVisual("Batmobile", "Plank")).toMatchObject({
      fidelity: "hitbox",
      renderedName: "Mantis",
      label: "HITBOX PLANK",
    });
  });
});
