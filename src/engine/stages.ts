import { getFighterDef } from './fighters';
import { FighterId, StageDefinition, StageId } from './types';

/** All arenas in roster order: each fighter's home stage. */
export const STAGE_ORDER: readonly StageId[] = [
  'neon_rooftop',
  'shibuya_skyrail',
  'ironclad_foundry',
  'astral_observatory',
  'midnight_bamboo_shrine',
  'bangkok_neon_ring',
  'voltaic_turbine',
  'glacier_sanctum',
  'kyoto_night_market',
  'crimson_citadel',
] as const;

export const DEFAULT_STAGE_ID: StageId = 'neon_rooftop';

export const STAGES: Record<StageId, StageDefinition> = {
  neon_rooftop: {
    id: 'neon_rooftop',
    name: 'NEO TOKYO ROOFTOP',
    shortName: 'NEO TOKYO',
    subtitle: 'RAIN // SKYLINE',
    homeFighterId: 'kael',
    imageFile: 'sprites/stage_neon_rooftop.webp',
    musicTrack: 'neo-tokyo',
    floorTint: '#00e5ff',
    accentColor: '#00e5ff',
  },
  shibuya_skyrail: {
    id: 'shibuya_skyrail',
    name: 'SHIBUYA SKYRAIL',
    shortName: 'SHIBUYA',
    subtitle: 'SUNSET // RAIL',
    homeFighterId: 'yumi',
    imageFile: 'sprites/stage_shibuya_skyrail.webp',
    musicTrack: 'shibuya',
    floorTint: '#ffb35c',
    accentColor: '#ff8a3d',
  },
  ironclad_foundry: {
    id: 'ironclad_foundry',
    name: 'IRONCLAD FOUNDRY',
    shortName: 'FOUNDRY',
    subtitle: 'MOLTEN // FORGE',
    homeFighterId: 'gaius',
    imageFile: 'sprites/stage_ironclad_foundry.webp',
    musicTrack: 'foundry-turbine',
    floorTint: '#ff7a2a',
    accentColor: '#ff6a1a',
  },
  astral_observatory: {
    id: 'astral_observatory',
    name: 'ASTRAL OBSERVATORY',
    shortName: 'OBSERVATORY',
    subtitle: 'ARCANE // ORBIT',
    homeFighterId: 'nyx',
    imageFile: 'sprites/stage_astral_observatory.webp',
    musicTrack: 'glacier-observatory',
    floorTint: '#8f7bff',
    accentColor: '#a78bfa',
  },
  midnight_bamboo_shrine: {
    id: 'midnight_bamboo_shrine',
    name: 'MIDNIGHT BAMBOO SHRINE',
    shortName: 'BAMBOO SHRINE',
    tileName: 'SHRINE',
    subtitle: 'MIST // TORII',
    homeFighterId: 'kage',
    imageFile: 'sprites/stage_midnight_bamboo_shrine.webp',
    musicTrack: 'kyoto-shrine',
    floorTint: '#3ddc97',
    accentColor: '#34e89e',
  },
  bangkok_neon_ring: {
    id: 'bangkok_neon_ring',
    name: 'BANGKOK NEON RING',
    shortName: 'BANGKOK RING',
    tileName: 'BANGKOK',
    subtitle: 'ROOFTOP // ARENA',
    homeFighterId: 'raja',
    imageFile: 'sprites/stage_bangkok_neon_ring.webp',
    musicTrack: 'shibuya',
    floorTint: '#ff9a3c',
    accentColor: '#ffb020',
  },
  crimson_citadel: {
    id: 'crimson_citadel',
    name: 'CRIMSON CITADEL',
    shortName: 'CITADEL',
    subtitle: 'BLOOD MOON // FORTRESS',
    homeFighterId: 'kurogane',
    imageFile: 'sprites/stage_crimson_citadel.webp',
    musicTrack: 'crimson-citadel',
    floorTint: '#d1123a',
    accentColor: '#ff1e42',
  },
  voltaic_turbine: {
    id: 'voltaic_turbine',
    name: 'VOLTAIC TURBINE',
    shortName: 'VOLTAIC TURBINE',
    tileName: 'TURBINE',
    subtitle: 'STORM // GENERATOR',
    homeFighterId: 'volt',
    imageFile: 'sprites/stage_voltaic_turbine.webp',
    musicTrack: 'foundry-turbine',
    floorTint: '#00f5d4',
    accentColor: '#00f5d4',
  },
  glacier_sanctum: {
    id: 'glacier_sanctum',
    name: 'GLACIER SANCTUM',
    shortName: 'GLACIER SANCTUM',
    tileName: 'GLACIER',
    subtitle: 'AURORA // TEMPLE',
    homeFighterId: 'hana',
    imageFile: 'sprites/stage_glacier_sanctum.webp',
    musicTrack: 'glacier-observatory',
    floorTint: '#7dd3fc',
    accentColor: '#7dd3fc',
  },
  kyoto_night_market: {
    id: 'kyoto_night_market',
    name: 'KYOTO NIGHT MARKET',
    shortName: 'KYOTO MARKET',
    tileName: 'KYOTO',
    subtitle: 'RAIN // LANTERNS',
    homeFighterId: 'rexx',
    imageFile: 'sprites/stage_kyoto_night_market.webp',
    musicTrack: 'kyoto-shrine',
    floorTint: '#ff7a3c',
    accentColor: '#ff5722',
  },
};

export const STAGE_LIST: readonly StageDefinition[] = STAGE_ORDER.map((id) => STAGES[id]);

export function isStageId(value: unknown): value is StageId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STAGES, value);
}

export function getStageDef(id: StageId): StageDefinition {
  return STAGES[id] ?? STAGES[DEFAULT_STAGE_ID];
}

/** Coerces any value into a valid StageId (unknown values fall back to the default stage). */
export function resolveStageId(value: unknown): StageId {
  return isStageId(value) ? value : DEFAULT_STAGE_ID;
}

export function getHomeStageForFighter(fighterId: FighterId): StageId {
  return getFighterDef(fighterId).homeStageId;
}

/** Arcade mode always fights each ladder opponent on that opponent's home stage. */
export function getArcadeStageForOpponent(opponentId: FighterId): StageId {
  return getHomeStageForFighter(opponentId);
}

/** Steps through STAGE_ORDER (wrapping) for keyboard / gamepad stage cycling. */
export function cycleStageId(current: StageId, delta: number): StageId {
  const count = STAGE_ORDER.length;
  const idx = Math.max(0, STAGE_ORDER.indexOf(current));
  const step = Math.trunc(delta) % count;
  return STAGE_ORDER[(idx + step + count) % count];
}
