import type { CostlyTurnover } from "./competitiveAnalysis";
import type { RotationFinding } from "./rotationAnalysis";

export type ReviewConfidence = "estimated" | "heuristic";

export interface ReviewOccurrence {
  id: string;
  time: number;
  team: 0 | 1;
  playerId: string | null;
  title: string;
  detail: string;
  impact: number;
  confidence: ReviewConfidence;
  source: "turnover" | "rotation";
}

export interface ReviewSignalGroup {
  id: string;
  kind: string;
  team: 0 | 1;
  title: string;
  detail: string;
  impact: number;
  confidence: ReviewConfidence;
  occurrences: ReviewOccurrence[];
  representative: ReviewOccurrence;
}

function turnoverImpact(turnover: CostlyTurnover): number {
  return Math.min(
    100,
    45 + turnover.valueDrop * 100 + (turnover.lastMan ? 12 : 0) +
      (turnover.counterattack ? 12 : 0),
  );
}

export function groupReviewSignals(
  turnovers: CostlyTurnover[],
  rotationFindings: RotationFinding[],
  limit = 8,
): ReviewSignalGroup[] {
  const buckets = new Map<string, { kind: string; items: ReviewOccurrence[] }>();
  const add = (key: string, kind: string, item: ReviewOccurrence) => {
    const bucket = buckets.get(key) ?? { kind, items: [] };
    bucket.items.push(item);
    buckets.set(key, bucket);
  };

  for (const turnover of turnovers) {
    add(`turnover-${turnover.team}-${turnover.playerId}`, "COSTLY TURNOVER", {
      id: turnover.id,
      time: turnover.time,
      team: turnover.team,
      playerId: turnover.playerId,
      title: turnover.playerName,
      detail: turnover.reasons.join(" · "),
      impact: turnoverImpact(turnover),
      confidence: "estimated",
      source: "turnover",
    });
  }
  for (const finding of rotationFindings) {
    add(`rotation-${finding.team}-${finding.kind}`, finding.label, {
      id: finding.id,
      time: finding.time,
      team: finding.team,
      playerId: finding.playerIds[0] ?? null,
      title: finding.label,
      detail: finding.detail,
      impact: finding.severity === "high" ? 72 : 52,
      confidence: "heuristic",
      source: "rotation",
    });
  }

  const groups: ReviewSignalGroup[] = [];
  for (const [id, bucket] of buckets) {
    const occurrences = [...bucket.items].sort(
      (left, right) => right.impact - left.impact || left.time - right.time,
    );
    const representative = occurrences[0];
    groups.push({
      id,
      kind: bucket.kind,
      team: representative.team,
      title: representative.title,
      detail: representative.detail,
      impact: Math.min(100, representative.impact + Math.min(15, (occurrences.length - 1) * 3)),
      confidence: representative.confidence,
      occurrences,
      representative,
    });
  }
  return [...groups]
    .sort((left, right) => right.impact - left.impact || left.representative.time - right.representative.time)
    .slice(0, Math.max(1, limit));
}
