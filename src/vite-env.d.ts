/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** wss:// URL of the Cloudflare multiplayer worker. Unset => online shows "unavailable"; offline play is unaffected. */
  readonly VITE_MULTIPLAYER_WS_URL?: string;
}
