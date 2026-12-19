import { z } from "zod";

const boolFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => (typeof value === "boolean" ? value : value.toLowerCase() === "true" || value === "1"))
  .default(true);

const boolFromEnvFalse = z
  .union([z.boolean(), z.string()])
  .transform((value) => (typeof value === "boolean" ? value : value.toLowerCase() === "true" || value === "1"))
  .default(false);

/** Unset or blank means not configured, so `KEY=` in a .env file turns a feature off. */
const optionalSecret = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

function list(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1).default("file:./prisma/dev.db"),
  PORT: z.coerce.number().int().positive().default(3001),
  WEB_ORIGIN: z.string().url().default("https://localhost:3174"),
  // Comma-separated additional allowed origins. An entry may contain one
  // `*.` wildcard for subdomains, e.g. https://*.holoim.pages.dev
  WEB_ORIGINS: z.string().default(""),
  UPLOADS_ROOT: z.string().min(1).optional(),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().min(1).default("auto"),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  PUBLIC_MEDIA_BASE_URL: z.string().url().optional(),
  USDZ_WORKER_ENABLED: boolFromEnv,
  UPLOAD_INTENT_CLEANUP_ENABLED: boolFromEnv,
  UPLOAD_INTENT_CLEANUP_INTERVAL_MS: z.coerce.number().int().positive().default(3_600_000),
  UPLOAD_INTENT_GRACE_MS: z.coerce.number().int().nonnegative().default(900_000),
  UPLOAD_INTENT_COMPLETED_RETENTION_MS: z.coerce.number().int().positive().default(86_400_000),
  USDZ_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  USDZ_STALE_CLAIM_MS: z.coerce.number().int().positive().default(1_200_000),
  AUTH_MAGIC_LINK_TTL_MS: z.coerce.number().int().positive().default(900_000),
  AUTH_SESSION_TTL_MS: z.coerce.number().int().positive().default(2_592_000_000),
  AUTH_DEV_EXPOSE_MAGIC_LINK: boolFromEnvFalse,
  // Test-only: accept an upload without an account, credited to the submitted name with no owner.
  // Set only where the e2e API is launched (scripts/test-api.ts); never in production config.
  TEST_OPEN_UPLOADS: boolFromEnvFalse,
  // Sign-in email: Cloudflare Email Service (REST). Off unless the account,
  // token and a from-address on an onboarded sending domain are all set.
  AUTH_EMAIL_FROM: optionalSecret,
  RESEND_API_KEY: optionalSecret,
  RESEND_API_ORIGIN: z.string().url().default("https://api.resend.com"),
  CLOUDFLARE_EMAIL_ACCOUNT_ID: optionalSecret,
  CLOUDFLARE_EMAIL_API_TOKEN: optionalSecret,
  CLOUDFLARE_EMAIL_API_ORIGIN: z.string().url().default("https://api.cloudflare.com/client/v4"),
  // Object search (PRD-060). Downloads are only allowed from the API host
  // and these comma-separated hosts.
  POLYHAVEN_API_ORIGIN: z.string().url().default("https://api.polyhaven.com"),
  POLYHAVEN_ALLOWED_HOSTS: z.string().default("dl.polyhaven.org,cdn.polyhaven.com"),
  // Poly Pizza (PRD-060 slice 2): searched only when a key is set.
  POLYPIZZA_API_KEY: optionalSecret,
  POLYPIZZA_API_ORIGIN: z.string().url().default("https://api.poly.pizza/v1.1"),
  POLYPIZZA_ALLOWED_HOSTS: z.string().default("static.poly.pizza"),
  // Voice search: Cloudflare Workers AI transcription, off unless both are set.
  WORKERS_AI_ACCOUNT_ID: optionalSecret,
  WORKERS_AI_API_TOKEN: optionalSecret,
  WORKERS_AI_API_ORIGIN: z.string().url().default("https://api.cloudflare.com/client/v4"),
  // Origins besides the web origins that may call /api/objects/* (the
  // capture app). Poly Pizza's terms forbid offering its models to third
  // parties, so these routes do not answer any origin.
  CAPTURE_ORIGINS: z.string().default("https://holoim-capture.pages.dev,https://*.holoim-capture.pages.dev"),
  // AI prompt-to-hologram (docs/features/prompt-to-hologram.md): optional server
  // LLM defaults (users may also pass BYOK headers per request).
  PROMPT_LLM_PROVIDER: z.enum(["anthropic", "openai", "google", "openrouter", "workers-ai", "mock"]).optional(),
  PROMPT_LLM_MODEL: optionalSecret,
  ANTHROPIC_API_KEY: optionalSecret,
  OPENAI_API_KEY: optionalSecret,
  GOOGLE_API_KEY: optionalSecret,
  OPENROUTER_API_KEY: optionalSecret,
  PROMPT_ENABLE_VOICE: boolFromEnv,
  PROMPT_BUILD_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000)
});

const parsed = envSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  PORT: process.env.PORT,
  WEB_ORIGIN: process.env.WEB_ORIGIN,
  WEB_ORIGINS: process.env.WEB_ORIGINS,
  UPLOADS_ROOT: process.env.UPLOADS_ROOT,
  STORAGE_DRIVER: process.env.STORAGE_DRIVER,
  S3_ENDPOINT: process.env.S3_ENDPOINT,
  S3_REGION: process.env.S3_REGION,
  S3_BUCKET: process.env.S3_BUCKET,
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
  PUBLIC_MEDIA_BASE_URL: process.env.PUBLIC_MEDIA_BASE_URL,
  USDZ_WORKER_ENABLED: process.env.USDZ_WORKER_ENABLED,
  UPLOAD_INTENT_CLEANUP_ENABLED: process.env.UPLOAD_INTENT_CLEANUP_ENABLED,
  UPLOAD_INTENT_CLEANUP_INTERVAL_MS: process.env.UPLOAD_INTENT_CLEANUP_INTERVAL_MS,
  UPLOAD_INTENT_GRACE_MS: process.env.UPLOAD_INTENT_GRACE_MS,
  UPLOAD_INTENT_COMPLETED_RETENTION_MS: process.env.UPLOAD_INTENT_COMPLETED_RETENTION_MS,
  USDZ_POLL_INTERVAL_MS: process.env.USDZ_POLL_INTERVAL_MS,
  USDZ_STALE_CLAIM_MS: process.env.USDZ_STALE_CLAIM_MS,
  AUTH_MAGIC_LINK_TTL_MS: process.env.AUTH_MAGIC_LINK_TTL_MS,
  AUTH_SESSION_TTL_MS: process.env.AUTH_SESSION_TTL_MS,
  AUTH_DEV_EXPOSE_MAGIC_LINK: process.env.AUTH_DEV_EXPOSE_MAGIC_LINK,
  TEST_OPEN_UPLOADS: process.env.TEST_OPEN_UPLOADS,
  AUTH_EMAIL_FROM: process.env.AUTH_EMAIL_FROM,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  RESEND_API_ORIGIN: process.env.RESEND_API_ORIGIN,
  CLOUDFLARE_EMAIL_ACCOUNT_ID: process.env.CLOUDFLARE_EMAIL_ACCOUNT_ID,
  CLOUDFLARE_EMAIL_API_TOKEN: process.env.CLOUDFLARE_EMAIL_API_TOKEN,
  CLOUDFLARE_EMAIL_API_ORIGIN: process.env.CLOUDFLARE_EMAIL_API_ORIGIN,
  POLYHAVEN_API_ORIGIN: process.env.POLYHAVEN_API_ORIGIN,
  POLYHAVEN_ALLOWED_HOSTS: process.env.POLYHAVEN_ALLOWED_HOSTS,
  POLYPIZZA_API_KEY: process.env.POLYPIZZA_API_KEY,
  POLYPIZZA_API_ORIGIN: process.env.POLYPIZZA_API_ORIGIN,
  POLYPIZZA_ALLOWED_HOSTS: process.env.POLYPIZZA_ALLOWED_HOSTS,
  WORKERS_AI_ACCOUNT_ID: process.env.WORKERS_AI_ACCOUNT_ID,
  WORKERS_AI_API_TOKEN: process.env.WORKERS_AI_API_TOKEN,
  WORKERS_AI_API_ORIGIN: process.env.WORKERS_AI_API_ORIGIN,
  CAPTURE_ORIGINS: process.env.CAPTURE_ORIGINS,
  PROMPT_LLM_PROVIDER: process.env.PROMPT_LLM_PROVIDER || undefined,
  PROMPT_LLM_MODEL: process.env.PROMPT_LLM_MODEL,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  PROMPT_ENABLE_VOICE: process.env.PROMPT_ENABLE_VOICE,
  PROMPT_BUILD_TIMEOUT_MS: process.env.PROMPT_BUILD_TIMEOUT_MS
});

if (parsed.STORAGE_DRIVER === "s3") {
  const missing = [
    ["S3_ENDPOINT", parsed.S3_ENDPOINT],
    ["S3_BUCKET", parsed.S3_BUCKET],
    ["S3_ACCESS_KEY_ID", parsed.S3_ACCESS_KEY_ID],
    ["S3_SECRET_ACCESS_KEY", parsed.S3_SECRET_ACCESS_KEY],
    ["PUBLIC_MEDIA_BASE_URL", parsed.PUBLIC_MEDIA_BASE_URL]
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(`STORAGE_DRIVER=s3 requires: ${missing.join(", ")}`);
  }
}

export const env = {
  ...parsed,
  POLYHAVEN_ALLOWED_HOST_LIST: list(parsed.POLYHAVEN_ALLOWED_HOSTS).map((host) => host.toLowerCase()),
  POLYPIZZA_ALLOWED_HOST_LIST: list(parsed.POLYPIZZA_ALLOWED_HOSTS).map((host) => host.toLowerCase()),
  WEB_ORIGIN_LIST: list(parsed.WEB_ORIGINS),
  CAPTURE_ORIGIN_LIST: list(parsed.CAPTURE_ORIGINS)
};
