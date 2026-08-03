import { describe, expect, it } from "vitest";
import { carMaterialKindForDistance } from "./materialLod";

describe("carMaterialKindForDistance", () => {
  it("uses progressive distance bands", () => {
    expect(carMaterialKindForDistance("high", 1000)).toBe("original");
    expect(carMaterialKindForDistance("high", 5000)).toBe("lambert");
    expect(carMaterialKindForDistance("low", 500)).toBe("original");
    expect(carMaterialKindForDistance("low", 1500)).toBe("lambert");
    expect(carMaterialKindForDistance("low", 3000, "lambert")).toBe("basic");
  });

  it("adds hysteresis around transitions", () => {
    expect(carMaterialKindForDistance("medium", 1800, "original")).toBe("original");
    expect(carMaterialKindForDistance("medium", 1800, "lambert")).toBe("lambert");
  });
});
