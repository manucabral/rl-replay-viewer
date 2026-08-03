import trainedModel from "./models/xg-model.json";

export const XG_FEATURE_NAMES = [
  "distanceMeters",
  "shotAngleDegrees",
  "heightMeters",
  "ballSpeedKph",
  "towardGoalSpeedKph",
  "defendersGoalSide",
  "keeperDistanceMeters",
  "keeperSpeedKph",
  "previousPass",
  "previousChallenge",
  "shooterBoost",
  "shooterMomentumKph",
  "onTarget",
] as const;

export type XgFeatureName = (typeof XG_FEATURE_NAMES)[number];

export interface ShotXgFeatures {
  distanceMeters: number;
  /** Horizontal opening angle to the goal mouth in degrees. */
  shotAngleDegrees?: number;
  heightMeters?: number;
  ballSpeedKph?: number;
  towardGoalSpeedKph?: number;
  /** Backwards-compatible alias used by older callers. */
  speedKph?: number;
  alignment: number;
  defendersGoalSide: number;
  keeperDistanceMeters?: number;
  keeperSpeedKph?: number;
  previousAction?: "pass" | "challenge" | "none";
  shooterBoost?: number;
  shooterMomentumKph?: number;
  onTarget: boolean;
}

export interface TrainedXgModel {
  version: number;
  trainedAt: string;
  source: string;
  sampleCount: number;
  positiveCount: number;
  featureNames: XgFeatureName[];
  means: number[];
  scales: number[];
  weights: number[];
  intercept: number;
  validation?: {
    samples: number;
    logLoss: number;
    brier: number;
  };
}

const model = trainedModel as TrainedXgModel;

function finite(value: number | undefined, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function sigmoid(value: number): number {
  if (value >= 0) {
    const exponential = Math.exp(-value);
    return 1 / (1 + exponential);
  }
  const exponential = Math.exp(value);
  return exponential / (1 + exponential);
}

export function shotXgVector(features: ShotXgFeatures): number[] {
  const ballSpeedKph = finite(features.ballSpeedKph, finite(features.speedKph));
  return [
    Math.max(0, finite(features.distanceMeters)),
    Math.max(0, finite(features.shotAngleDegrees, finite(features.alignment) * 90)),
    Math.max(0, finite(features.heightMeters, model.means[2])),
    Math.max(0, ballSpeedKph),
    Math.max(0, finite(features.towardGoalSpeedKph, ballSpeedKph)),
    Math.max(0, finite(features.defendersGoalSide)),
    Math.max(0, finite(features.keeperDistanceMeters, model.means[6])),
    Math.max(0, finite(features.keeperSpeedKph, model.means[7])),
    features.previousAction === "pass" ? 1 : 0,
    features.previousAction === "challenge" ? 1 : 0,
    Math.max(0, Math.min(100, finite(features.shooterBoost, model.means[10]))),
    Math.max(0, finite(features.shooterMomentumKph, model.means[11])),
    features.onTarget ? 1 : 0,
  ];
}

/** Runs the versioned logistic model produced by `npm run train:xg`. */
export function computeShotXg(features: ShotXgFeatures): number {
  const vector = shotXgVector(features);
  let logit = finite(model.intercept, -2.2);
  for (let index = 0; index < XG_FEATURE_NAMES.length; index += 1) {
    const mean = finite(model.means[index]);
    const scale = Math.max(1e-6, finite(model.scales[index], 1));
    logit += ((vector[index] - mean) / scale) * finite(model.weights[index]);
  }
  return Math.max(0.001, Math.min(0.999, sigmoid(logit)));
}

export function getXgModelInfo(): Readonly<TrainedXgModel> {
  return model;
}

export interface ExpectedGoalsSummary {
  shots: number;
  goals: number;
  xg: number;
  xgDelta: number;
}

export function summarizeExpectedGoals(
  shots: Array<{ xg: number; result: "goal" | "save" | "miss" | "unknown" }>,
): ExpectedGoalsSummary {
  let xg = 0;
  let goals = 0;
  for (const shot of shots) {
    xg += shot.xg;
    if (shot.result === "goal") goals += 1;
  }
  return { shots: shots.length, goals, xg, xgDelta: goals - xg };
}
