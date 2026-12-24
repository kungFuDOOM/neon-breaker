import { ARCADE_FINAL_BOSS_ID, getFighterDef } from './fighters';
import { getArcadeStageForOpponent } from './stages';
import { FighterId, StageId } from './types';

/** Normalized (0..1) position of a stage node on the Arcade Neon Map. */
export interface MapPoint {
  x: number;
  y: number;
}

export const MAP_BOUNDS = { min: 0.06, max: 0.94 } as const;
export const MAP_MIN_NODE_DISTANCE = 0.15;

/** Short on-map labels for every home stage. */
export const MAP_NODE_LABELS: Record<StageId, string> = {
  neon_rooftop: 'NEO TOKYO',
  shibuya_skyrail: 'SHIBUYA',
  ironclad_foundry: 'FOUNDRY',
  astral_observatory: 'OBSERVATORY',
  midnight_bamboo_shrine: 'SHRINE',
  bangkok_neon_ring: 'BANGKOK',
  crimson_citadel: 'CITADEL',
  voltaic_turbine: 'TURBINE',
  glacier_sanctum: 'GLACIER',
  kyoto_night_market: 'KYOTO',
};

/**
 * Positions are tuned so that the ladder routes of all ten fighters (home stage, the other
 * stages in roster order, then the final boss) cross each other as little as possible.
 */
export const MAP_NODE_POSITIONS: Record<StageId, MapPoint> = {
  neon_rooftop: { x: 0.88, y: 0.88 },
  shibuya_skyrail: { x: 0.86, y: 0.50 },
  ironclad_foundry: { x: 0.90, y: 0.12 },
  astral_observatory: { x: 0.64, y: 0.74 },
  midnight_bamboo_shrine: { x: 0.62, y: 0.14 },
  bangkok_neon_ring: { x: 0.60, y: 0.44 },
  voltaic_turbine: { x: 0.36, y: 0.86 },
  glacier_sanctum: { x: 0.34, y: 0.16 },
  kyoto_night_market: { x: 0.34, y: 0.50 },
  crimson_citadel: { x: 0.10, y: 0.66 },
};

export interface ArcadeLeg {
  /** 1-based fight number this leg leads into. */
  fight: number;
  totalFights: number;
  fromStage: StageId;
  toStage: StageId;
  /** Opponent fought at `toStage`. */
  opponentId: FighterId;
  isFinalBoss: boolean;
}

/**
 * Ordered stages of an Arcade run: index 0 is the player's own home stage (route start),
 * index N is the stage of fight N.
 */
export function getArcadeRoute(playerId: FighterId, ladder: readonly FighterId[]): StageId[] {
  return [getFighterDef(playerId).homeStageId, ...ladder.map((id) => getArcadeStageForOpponent(id))];
}

/** Leg travelled to reach fight `fight` (1-based). Fight 1 starts at the player's home stage. */
export function getArcadeLeg(
  playerId: FighterId,
  ladder: readonly FighterId[],
  fight: number,
): ArcadeLeg | null {
  if (!Number.isInteger(fight) || fight < 1 || fight > ladder.length) return null;
  const route = getArcadeRoute(playerId, ladder);
  const opponentId = ladder[fight - 1];
  return {
    fight,
    totalFights: ladder.length,
    fromStage: route[fight - 1],
    toStage: route[fight],
    opponentId,
    isFinalBoss: opponentId === ARCADE_FINAL_BOSS_ID && fight === ladder.length,
  };
}

/** Control point of the gently curved route segment between two stages. */
export function getLegControlPoint(from: MapPoint, to: MapPoint): MapPoint {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const bend = 0.12;
  return { x: mx - dy * bend, y: my + dx * bend };
}

export function pointOnLeg(from: MapPoint, to: MapPoint, t: number): MapPoint {
  const c = getLegControlPoint(from, to);
  const u = Math.min(1, Math.max(0, t));
  const a = (1 - u) * (1 - u);
  const b = 2 * (1 - u) * u;
  const d = u * u;
  return {
    x: a * from.x + b * c.x + d * to.x,
    y: a * from.y + b * c.y + d * to.y,
  };
}

// ---- Cutscene timeline -------------------------------------------------------

export const ARCADE_TRAVEL_MS = 3700;
export const TRAVEL_START = 384 / ARCADE_TRAVEL_MS;
export const TRAVEL_END = 2304 / ARCADE_TRAVEL_MS;
export const TRAVEL_IMPACT_SPAN = 640 / ARCADE_TRAVEL_MS;

export interface TravelPhase {
  /** 0..1 progress along the route leg (eased). */
  route: number;
  /** 0..1 arrival impact animation progress (0 before landing). */
  impact: number;
  /** 0..1 overall intro fade/slide progress. */
  intro: number;
  traveling: boolean;
  arrived: boolean;
}

export function getTravelPhase(progress: number): TravelPhase {
  const p = Math.min(1, Math.max(0, progress));
  const raw = Math.min(1, Math.max(0, (p - TRAVEL_START) / (TRAVEL_END - TRAVEL_START)));
  const route = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
  const impact = p >= TRAVEL_END ? Math.min(1, (p - TRAVEL_END) / TRAVEL_IMPACT_SPAN) : 0;
  return {
    route,
    impact,
    intro: Math.min(1, p / TRAVEL_START),
    traveling: p >= TRAVEL_START && p < TRAVEL_END,
    arrived: p >= TRAVEL_END,
  };
}
