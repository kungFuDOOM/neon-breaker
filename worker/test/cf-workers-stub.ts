// Minimal stand-in for the `cloudflare:workers` module (vitest alias, see vitest.config.ts).
export class DurableObject<E = unknown> {
  constructor(readonly ctx: unknown, readonly env: E) {}
}
