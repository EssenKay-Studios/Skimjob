// Server settings from the environment. Unset DATABASE_URL means PGlite, so
// `pnpm dev` works with nothing installed.
import { PRICES } from "./llm/prices";

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  /** Real Postgres; null falls back to PGlite. */
  readonly databaseUrl: string | null;
  /** PGlite data directory; null keeps it in memory. Ignored with databaseUrl. */
  readonly pgliteDir: string | null;
  /** DEV_LOGIN=1 enables the dev sign-in stub (M2-2). Never in a deployment. */
  readonly devLogin: boolean;
  /** ALLOWED_ORIGINS (comma-separated): browser origins, besides the server's own host, that may open game sockets. */
  readonly allowedOrigins: readonly string[];
  /**
   * TIME_SCALE (0 < x ≤ 1, default 1): every preset's wall times are multiplied
   * by it, so a 15-min game runs in a minute or two for E2E tests and solo dev
   * play. Always 1 in production, whatever TIME_SCALE says.
   */
  readonly timeScale: number;
  /**
   * NODE_ENV=production (the Lightsail deployment, docs/deploy.md): secure cookies,
   * trust the TLS proxy's X-Forwarded-* headers, listen on 0.0.0.0 by
   * default, no dev origins, and the dev sign-in stub stays off even with DEV_LOGIN=1.
   */
  readonly production: boolean;
  /** PUBLIC_ORIGIN: the origin people open (https://skimjob.duckdns.org); always allowed to open game sockets. */
  readonly publicOrigin: string | null;
  /** WEB_DIR: the built web app (apps/web/dist) to serve, with SPA fallback; null serves none (dev uses Vite). */
  readonly webDir: string | null;
  /**
   * "Sign in with Google" (M2-12): on when GOOGLE_CLIENT_ID and
   * GOOGLE_CLIENT_SECRET are set. The redirect URI is GOOGLE_REDIRECT_URL, or
   * PUBLIC_ORIGIN (outside production: the Vite dev origin) + GOOGLE_CALLBACK_PATH.
   * docs/deploy.md "Google sign-in".
   */
  readonly google: { readonly clientId: string; readonly clientSecret: string; readonly redirectUri: string } | null;
  /** Talking bots' LLM layer (#345, docs/deploy.md "Talking bots"). */
  readonly llm: LlmConfig;
}

const LLM_PROVIDERS = ["anthropic", "openai", "gemini", "deepseek"] as const;
type LlmProviderName = (typeof LLM_PROVIDERS)[number];

/** One role's model. The key never leaves the server and is never logged. */
export interface LlmModelConfig {
  readonly provider: LlmProviderName;
  readonly model: string;
  readonly apiKey: string;
}

export interface LlmConfig {
  /** LLM_OFF=1: the kill switch, no LLM call at all, server-wide. */
  readonly off: boolean;
  /** LLM_PROVIDER + LLM_MODEL: bot decisions. Null: none (the bots play as today). */
  readonly decision: LlmModelConfig | null;
  /** LLM_TALK_PROVIDER + LLM_TALK_MODEL: bot chat. Null: none. */
  readonly talk: LlmModelConfig | null;
}

const LLM_KEYS: Readonly<Record<LlmProviderName, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};

/** The Vite dev server and the Playwright one (M2-5a), whose proxies keep the browser's Origin. */
export const DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:5179", "http://127.0.0.1:5179"];

/** Where Google sends the browser back: under /api, so Vite's dev proxy reaches it too (web.ts strips the prefix). */
export const GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";

/** A startup failure whose message is the whole story: print it, exit 1. */
export class StartupError extends Error {}

type Env = Readonly<Record<string, string | undefined>>;

export function loadConfig(env: Env = process.env): ServerConfig {
  // Unset or blank means the default, like HOST. Otherwise digits only, so
  // "0x50" or "1e3" isn't read as a number by accident.
  const rawPort = env.PORT?.trim() || "3000";
  const port = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : NaN;
  if (!(port >= 1 && port <= 65535)) throw new StartupError(`PORT must be a whole number from 1 to 65535, got ${JSON.stringify(env.PORT)}`);
  const pgliteDir = env.PGLITE_DIR?.trim() || ".pglite";
  const production = env.NODE_ENV === "production";
  // A stray TIME_SCALE must never speed up a real playtest: production ignores it (main.ts warns).
  const rawScale = production ? "1" : env.TIME_SCALE?.trim() || "1";
  const timeScale = /^\d*\.?\d+$/.test(rawScale) ? Number(rawScale) : NaN;
  if (!(timeScale > 0 && timeScale <= 1)) throw new StartupError(`TIME_SCALE must be a number above 0 and at most 1, got ${JSON.stringify(env.TIME_SCALE)}`);
  const publicOrigin = env.PUBLIC_ORIGIN?.trim() ? parseOrigin(env.PUBLIC_ORIGIN.trim()) : null;
  const listed = env.ALLOWED_ORIGINS?.trim()
    ? env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
    : production ? [] : DEV_ORIGINS;
  return {
    port,
    // Loopback by default in dev; HOST=0.0.0.0 lets phones on the LAN join.
    // In production the platform's proxy must reach it, so 0.0.0.0.
    host: env.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
    databaseUrl: env.DATABASE_URL || null,
    pgliteDir: pgliteDir === "memory" ? null : pgliteDir,
    devLogin: env.DEV_LOGIN === "1" && !production,
    allowedOrigins: publicOrigin && !listed.includes(publicOrigin) ? [...listed, publicOrigin] : listed,
    production,
    publicOrigin,
    webDir: env.WEB_DIR?.trim() || null,
    timeScale,
    google: googleConfig(env, publicOrigin ?? (production ? null : DEV_ORIGINS[0]!)),
    llm: { off: env.LLM_OFF === "1", decision: llmModel(env, "LLM_PROVIDER", "LLM_MODEL"), talk: llmModel(env, "LLM_TALK_PROVIDER", "LLM_TALK_MODEL") },
  };
}

/** `origin`: PUBLIC_ORIGIN, or outside production the Vite dev origin; null means there's no default callback. */
function googleConfig(env: Env, origin: string | null): ServerConfig["google"] {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) throw new StartupError("Google sign-in needs both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or neither)");
  const raw = env.GOOGLE_REDIRECT_URL?.trim() || (origin ? `${origin}${GOOGLE_CALLBACK_PATH}` : "");
  if (!raw) throw new StartupError("Google sign-in needs GOOGLE_REDIRECT_URL (or PUBLIC_ORIGIN) for its callback URL");
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    // reported below
  }
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:") || !url.pathname.endsWith(GOOGLE_CALLBACK_PATH) || url.search || url.hash) {
    throw new StartupError(`GOOGLE_REDIRECT_URL must be a URL ending in ${GOOGLE_CALLBACK_PATH}, got ${JSON.stringify(raw)}`);
  }
  return { clientId, clientSecret, redirectUri: url.href };
}

/** One role's provider and model, both or neither; the provider's key must be set and the model priced. */
function llmModel(env: Env, providerVar: string, modelVar: string): LlmModelConfig | null {
  const provider = env[providerVar]?.trim() ?? "";
  const model = env[modelVar]?.trim() ?? "";
  if (!provider && !model) return null;
  if (!provider || !model) throw new StartupError(`${providerVar} and ${modelVar} go together (set both or neither)`);
  if (!(LLM_PROVIDERS as readonly string[]).includes(provider)) throw new StartupError(`${providerVar} must be one of ${LLM_PROVIDERS.join(", ")}, got ${JSON.stringify(provider)}`);
  const name = provider as LlmProviderName;
  if (!PRICES[model]) throw new StartupError(`${modelVar}=${model} has no price in apps/server/src/llm/prices.ts; add it there first`);
  const apiKey = env[LLM_KEYS[name]]?.trim() ?? "";
  if (!apiKey) throw new StartupError(`${providerVar}=${name} needs ${LLM_KEYS[name]}`);
  return { provider: name, model, apiKey };
}

/** `https://skimjob.duckdns.org` (no path, no trailing slash), or a StartupError. */
function parseOrigin(raw: string): string {
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    // reported below
  }
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:") || url.origin !== raw.replace(/\/$/, "")) {
    throw new StartupError(`PUBLIC_ORIGIN must be an origin like https://skimjob.duckdns.org, got ${JSON.stringify(raw)}`);
  }
  return url.origin;
}
