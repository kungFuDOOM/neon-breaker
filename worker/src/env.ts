import type { LobbyDO } from './lobby';
import type { MatchDO } from './match';

export interface Env {
  LOBBY: DurableObjectNamespace<LobbyDO>;
  MATCH: DurableObjectNamespace<MatchDO>;
  EXTRA_ALLOWED_ORIGINS?: string;
}

export const LOBBY_NAME = 'main';
