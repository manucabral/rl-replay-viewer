export type CarVisualFidelity = "exact" | "family" | "hitbox";

export interface CarVisualResolution {
  fidelity: CarVisualFidelity;
  requestedName: string;
  renderedName: string;
  label: string;
}

const EXACT_MODELS = new Map(
  ["Octane", "Fennec", "Dominus", "Breakout", "Merc", "Mantis", "X-Devil"].map(
    (name) => [name.toLocaleLowerCase(), name],
  ),
);

const FAMILY_MODELS = new Map<string, string>([
  ["octane zsr", "Octane"],
  ["dominus gt", "Dominus"],
  ["breakout type-s", "Breakout"],
  ["x-devil mk2", "X-Devil"],
]);

const HITBOX_REPRESENTATIVES = new Map<string, string>([
  ["octane", "Octane"],
  ["hybrid", "X-Devil"],
  ["dominus", "Dominus"],
  ["breakout", "Breakout"],
  ["plank", "Mantis"],
  ["merc", "Merc"],
]);

function normalized(value: string | null | undefined) {
  return (value ?? "").trim().toLocaleLowerCase();
}

export function resolveCarVisual(
  carName: string | null | undefined,
  hitboxType: string | null | undefined,
): CarVisualResolution {
  const requestedName = carName?.trim() || "Unknown car";
  const exact = EXACT_MODELS.get(normalized(carName));
  if (exact) {
    return {
      fidelity: "exact",
      requestedName,
      renderedName: exact,
      label: "EXACT MODEL",
    };
  }

  const family = FAMILY_MODELS.get(normalized(carName));
  if (family) {
    return {
      fidelity: "family",
      requestedName,
      renderedName: family,
      label: `${family.toLocaleUpperCase()} FAMILY`,
    };
  }

  const representative =
    HITBOX_REPRESENTATIVES.get(normalized(hitboxType)) ?? "Octane";
  return {
    fidelity: "hitbox",
    requestedName,
    renderedName: representative,
    label: `HITBOX ${String(hitboxType || "Octane").toLocaleUpperCase()}`,
  };
}

export function isExactCarVisual(
  carName: string | null | undefined,
  hitboxType: string | null | undefined,
) {
  return resolveCarVisual(carName, hitboxType).fidelity === "exact";
}
