// Friend-room codes: short, unambiguous (no 0/O/1/I/L), case-insensitive.

export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 5;

/** `rand` returns a uniformly random integer in [0, max). */
export function generateRoomCode(rand: (max: number) => number): string {
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) out += ROOM_CODE_ALPHABET[rand(ROOM_CODE_ALPHABET.length)];
  return out;
}

/** Uppercases and strips spaces/dashes so "ab-c d2" typed by hand still works. */
export function normalizeRoomCode(raw: string): string {
  return String(raw).toUpperCase().replace(/[\s-]+/g, '');
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of code) if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/** Returns the canonical code or null when the input can't be a room code. */
export function parseRoomCode(raw: string): string | null {
  const code = normalizeRoomCode(raw);
  return isValidRoomCode(code) ? code : null;
}
