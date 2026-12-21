import type { LobbyDO } from './lobby';
import type { MatchDO } from './match';

export interface Env {
  LOBBY: DurableObjectNamespace<LobbyDO>;
  MATCH: DurableObjectNamespace<MatchDO>;
  EXTRA_ALLOWED_ORIGINS?: string;
  /** Moderator key for /admin/api/*. Set with `wrangler secret put MOD_SECRET` (never committed). */
  MOD_SECRET?: string;
}

export const LOBBY_NAME = 'main';

/** Internal header the Worker uses to hand the client IP to the lobby DO (always overwritten; never persisted raw). */
export const IP_HEADER = 'x-nb-client-ip';
