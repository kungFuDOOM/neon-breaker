// Fighter / stage ids the server may hand out as defaults. Kept as plain strings (no engine import) so the
// worker bundle stays tiny; roster.test.ts asserts these match the real engine lists.

export const ONLINE_FIGHTERS = [
  'kael',
  'yumi',
  'gaius',
  'nyx',
  'kage',
  'raja',
  'kurogane',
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
  'crimson_citadel',
  'voltaic_turbine',
  'glacier_sanctum',
  'kyoto_night_market',
] as const;

export function isOnlineFighter(id: unknown): id is (typeof ONLINE_FIGHTERS)[number] {
  return typeof id === 'string' && (ONLINE_FIGHTERS as readonly string[]).includes(id);
}
export function isOnlineStage(id: unknown): id is (typeof ONLINE_STAGES)[number] {
  return typeof id === 'string' && (ONLINE_STAGES as readonly string[]).includes(id);
}
