import type { RawReplayFramesData } from "@rlrml/player";
import type { ReplayListItem, ReplayMetadata } from "../types";

const MAP_NAMES: Record<string, string> = {
  EuroStadium: "Mannfield",
  NeoTokyo_Arcade: "Neo Tokyo",
  NeoTokyo_Standard: "Neo Tokyo",
  Park: "Beckwith Park",
  Stadium: "DFH Stadium",
  TrainStation: "Urban Central",
  UtopiaStadium: "Utopia Coliseum",
};

const GAME_TYPE_NAMES: Record<string, string> = {
  Casual: "CASUAL",
  Lan: "LAN",
  Offline: "OFFLINE",
  Private: "PRIVATE",
  Ranked: "RANKED",
  Tournament: "TOURNAMENT",
  Unknown: "MATCH",
};

function unwrapHeader(value: unknown): string | number | boolean | null {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["Str", "Name", "Int", "Float", "QWord", "Bool"]) {
    const unwrapped = record[key];
    if (
      typeof unwrapped === "string" ||
      typeof unwrapped === "number" ||
      typeof unwrapped === "boolean"
    ) {
      return unwrapped;
    }
  }
  return null;
}

function friendlyMapName(rawName: string | null): string {
  if (!rawName) return "UNKNOWN MAP";
  const normalized = rawName.replace(/_P$/i, "");
  if (MAP_NAMES[normalized]) return MAP_NAMES[normalized].toUpperCase();
  return normalized
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toUpperCase();
}

function formattedReplayDate(rawDate: string | null, fallback: number): string {
  if (rawDate) {
    const match = rawDate.match(
      /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2})-(\d{2})-(\d{2})$/,
    );
    if (match) {
      const [, year, month, day, hour, minute, second] = match;
      const date = new Date(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute),
        Number(second),
      );
      return new Intl.DateTimeFormat("en-US", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
        .format(date)
        .toUpperCase();
    }
  }
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(fallback)
    .toUpperCase();
}

export function getReplayMetadata(
  raw: RawReplayFramesData | RawReplayFramesData["meta"],
  item: ReplayListItem,
): ReplayMetadata {
  const meta = "meta" in raw ? raw.meta : raw;
  const headers = new Map(
    meta.all_headers.map(([key, value]) => [key, unwrapHeader(value)]),
  );
  const replayName = headers.get("ReplayName");
  const mapName = headers.get("MapName");
  const replayDate = headers.get("Date");
  const ownerPlayerName = headers.get("PlayerName");
  const teamSize = Number(headers.get("TeamSize"));
  const gameType = meta.game_type.game_type;
  const season = meta.season;

  return {
    title:
      typeof replayName === "string" && replayName.trim()
        ? replayName.trim()
        : item.name.replace(/\.replay$/i, ""),
    map: friendlyMapName(typeof mapName === "string" ? mapName : null),
    mode: `${GAME_TYPE_NAMES[gameType] ?? gameType.toUpperCase()}${
      Number.isFinite(teamSize) && teamSize > 0 ? ` · ${teamSize}V${teamSize}` : ""
    }`,
    date: formattedReplayDate(
      typeof replayDate === "string" ? replayDate : null,
      item.lastModified,
    ),
    season: season ? `S${season.number}` : null,
    ownerPlayerName:
      typeof ownerPlayerName === "string" && ownerPlayerName.trim()
        ? ownerPlayerName.trim()
        : null,
  };
}
