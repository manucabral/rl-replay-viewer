import {
  XG_FEATURE_NAMES,
  shotXgVector,
  type ShotXgFeatures,
  type TrainedXgModel,
} from "./expectedGoals";

export interface XgTrainingExample {
  features: ShotXgFeatures;
  goal: boolean;
}

function sigmoid(value: number): number {
  if (value >= 0) {
    const exponential = Math.exp(-value);
    return 1 / (1 + exponential);
  }
  const exponential = Math.exp(value);
  return exponential / (1 + exponential);
}

function probability(
  vector: number[],
  means: number[],
  scales: number[],
  weights: number[],
  intercept: number,
) {
  let value = intercept;
  for (let index = 0; index < vector.length; index += 1) {
    value += ((vector[index] - means[index]) / scales[index]) * weights[index];
  }
  return Math.max(1e-6, Math.min(1 - 1e-6, sigmoid(value)));
}

function metrics(
  examples: XgTrainingExample[],
  means: number[],
  scales: number[],
  weights: number[],
  intercept: number,
) {
  if (!examples.length) return { samples: 0, logLoss: 0, brier: 0 };
  let logLoss = 0;
  let brier = 0;
  for (const example of examples) {
    const predicted = probability(
      shotXgVector(example.features),
      means,
      scales,
      weights,
      intercept,
    );
    const label = example.goal ? 1 : 0;
    logLoss -= label * Math.log(predicted) + (1 - label) * Math.log(1 - predicted);
    brier += (predicted - label) ** 2;
  }
  return {
    samples: examples.length,
    logLoss: logLoss / examples.length,
    brier: brier / examples.length,
  };
}

export function fitXgModel(
  training: XgTrainingExample[],
  validation: XgTrainingExample[] = [],
  source = "local replay corpus",
): TrainedXgModel {
  if (training.length < 10) {
    throw new Error("At least 10 labeled shots are required to train xG.");
  }
  const vectors = training.map((example) => shotXgVector(example.features));
  const means = XG_FEATURE_NAMES.map((_, feature) =>
    vectors.reduce((sum, vector) => sum + vector[feature], 0) / vectors.length,
  );
  const scales = XG_FEATURE_NAMES.map((_, feature) => {
    const variance =
      vectors.reduce(
        (sum, vector) => sum + (vector[feature] - means[feature]) ** 2,
        0,
      ) / vectors.length;
    return Math.max(1e-3, Math.sqrt(variance));
  });
  const positives = training.filter((example) => example.goal).length;
  const rate = Math.max(0.01, Math.min(0.99, positives / training.length));
  let intercept = Math.log(rate / (1 - rate));
  const weights = new Array<number>(XG_FEATURE_NAMES.length).fill(0);
  const l2 = 0.012;
  for (let epoch = 0; epoch < 2400; epoch += 1) {
    const gradient = new Array<number>(weights.length).fill(0);
    let interceptGradient = 0;
    for (let row = 0; row < vectors.length; row += 1) {
      const standardized = vectors[row].map(
        (value, feature) => (value - means[feature]) / scales[feature],
      );
      let logit = intercept;
      for (let feature = 0; feature < weights.length; feature += 1) {
        logit += standardized[feature] * weights[feature];
      }
      const error = sigmoid(logit) - (training[row].goal ? 1 : 0);
      interceptGradient += error;
      for (let feature = 0; feature < weights.length; feature += 1) {
        gradient[feature] += error * standardized[feature];
      }
    }
    const learningRate = 0.08 / (1 + epoch / 700);
    intercept -= learningRate * (interceptGradient / vectors.length);
    for (let feature = 0; feature < weights.length; feature += 1) {
      weights[feature] -=
        learningRate * (gradient[feature] / vectors.length + l2 * weights[feature]);
    }
  }
  const evaluation = validation.length ? validation : training;
  return {
    version: 1,
    trainedAt: new Date().toISOString(),
    source,
    sampleCount: training.length,
    positiveCount: positives,
    featureNames: [...XG_FEATURE_NAMES],
    means,
    scales,
    weights,
    intercept,
    validation: metrics(evaluation, means, scales, weights, intercept),
  };
}
