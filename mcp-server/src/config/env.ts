import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  PUBLIC_BASE_URL: z.string().url().default("https://smudge-chi.vercel.app"),
  INK_RPC_URL: z.string().url().default("https://rpc-gel.inkonchain.com"),
  INK_FALLBACK_RPC_URL: z.string().url().default("https://ink-rpc.publicnode.com"),
  SESSION_KEY_MASTER_SECRET: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "Must be a 64-character hex string (32 bytes)")
    .default("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
  DRY_RUN: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  SUPABASE_URL: z.string().optional().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),
  NADO_API_URL: z
    .string()
    .url()
    .default("https://gateway.prod.nado.xyz/v1")
    .transform((url) =>
      url === "https://gateway.nado.xyz/v1" ? "https://gateway.prod.nado.xyz/v1" : url
    ),
  NADO_ARCHIVE_URL: z.string().url().default("https://archive.prod.nado.xyz/v1"),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = EnvSchema.parse(process.env);
  }
  return cachedEnv;
}

export function isSupabaseConfigured(env: AppEnv = getEnv()): boolean {
  return Boolean(env.SUPABASE_URL.trim() && env.SUPABASE_SERVICE_ROLE_KEY.trim());
}
