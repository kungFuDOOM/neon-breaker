// Fighter / stage ids allowed in online play (excludes boss Kurogane). Kept as plain strings
// (no engine import) so the worker bundle stays tiny; shared.test.ts verifies these against the engine.

export const ONLINE_FIGHTERS = [
  'kael',
  'yumi',
  'gaius',
  'nyx',
  'kage',
  'raja',
  'volt',
  'hana',
  'rexx',
] as const;
export const ONLINE_STAGES = [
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

export function isOnlineFighter(id: unknown): id is (typeof ONLINE_FIGHTERS)[number] {
  return typeof id === 'string' && (ONLINE_FIGHTERS as readonly string[]).includes(id);
}
export function isOnlineStage(id: unknown): id is (typeof ONLINE_STAGES)[number] {
  return typeof id === 'string' && (ONLINE_STAGES as readonly string[]).includes(id);
}
