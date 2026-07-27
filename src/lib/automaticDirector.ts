import type { CameraMode } from "../types";
import type {
  TacticalAnalysis,
  TacticalEvent,
  TacticalPlay,
} from "./tacticalAnalysis";

export interface DirectorCue {
  id: string;
  mode: Extract<CameraMode, "ballOrbit" | "follow">;
  playerId: string | null;
  label: string;
  team: 0 | 1 | null;
}

const WIDE_CUE: DirectorCue = {
  id: "wide",
  mode: "ballOrbit",
  playerId: null,
  label: "Wide shot",
  team: null,
};

function activePlay(
  plays: TacticalPlay[],
  currentTime: number,
): TacticalPlay | null {
  let low = 0;
  let high = plays.length - 1;
  let candidate = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (plays[middle].start <= currentTime) {
      candidate = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  const play = candidate >= 0 ? plays[candidate] : null;
  return play && currentTime <= play.end ? play : null;
}

function keyEvent(
  tactical: TacticalAnalysis,
  play: TacticalPlay,
): TacticalEvent | null {
  let fallback: TacticalEvent | null = null;
  for (const event of tactical.events) {
    if (!play.eventIds.includes(event.id)) continue;
    fallback ??= event;
    if (event.kind === play.keyEventKind) return event;
  }
  return fallback;
}

/**
 * Resolves a camera cut from Worker-generated play ranges. Called at the
 * session publication cadence; it does not sample motion or allocate per frame.
 */
export function directorCueAtTime(
  tactical: TacticalAnalysis,
  currentTime: number,
): DirectorCue {
  const play = activePlay(tactical.plays, currentTime);
  if (!play) return WIDE_CUE;
  const event = keyEvent(tactical, play);
  const wantsWide =
    play.keyEventKind === "challenge" ||
    play.keyEventKind === "double_commit";
  if (wantsWide || !event?.playerId) {
    return {
      id: `${play.id}:wide`,
      mode: "ballOrbit",
      playerId: null,
      label: play.title,
      team: play.team,
    };
  }
  return {
    id: `${play.id}:follow:${event.playerId}`,
    mode: "follow",
    playerId: event.playerId,
    label: `${play.title} · ${event.playerName}`,
    team: play.team,
  };
}
