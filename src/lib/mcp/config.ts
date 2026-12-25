import { createPublicClient, fallback, getAddress, http, type Address } from "viem";
import { ink } from "viem/chains";

export const INK_CHAIN_ID = 57073;
export const INK_EXPLORER_URL = "https://explorer.inkonchain.com";
export const PRODUCTION_BASE_URL = "https://smudge-chi.vercel.app";

export function getPublicBaseUrl(req?: Request): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  if (req) {
    try {
      return new URL(req.url).origin;
    } catch {
      // fall through
    }
  }
  return PRODUCTION_BASE_URL;
}

export function getInkRpcUrl(): string {
  return process.env.INK_RPC_URL?.trim() || "https://rpc-gel.inkonchain.com";
}

export function getNadoApiUrl(): string {
  const raw = process.env.NADO_API_URL?.trim() || "https://gateway.prod.nado.xyz/v1";
  return raw === "https://gateway.nado.xyz/v1"
    ? "https://gateway.prod.nado.xyz/v1"
    : raw.replace(/\/$/, "");
}

export function getNadoArchiveUrl(): string {
  return (process.env.NADO_ARCHIVE_URL?.trim() || "https://archive.prod.nado.xyz/v1").replace(
    /\/$/,
    ""
  );
}

export function isDryRun(): boolean {
  return process.env.DRY_RUN === "true";
}

export interface InkTokenInfo {
  symbol: string;
  address: Address | "native";
  decimals: number;
  fallbackUsdPrice: number;
}

export const INK_TOKENS = {
  ETH: {
    symbol: "ETH",
    address: "native",
    decimals: 18,
    fallbackUsdPrice: 1606.0,
  },
  WETH: {
    symbol: "WETH",
    address: getAddress("0x4200000000000000000000000000000000000006"),
    decimals: 18,
    fallbackUsdPrice: 1606.0,
  },
  USDT0: {
    symbol: "USDT0",
    address: getAddress("0x0200c29006150606b650577bbe7b6248f58470c1"),
    decimals: 6,
    fallbackUsdPrice: 1.0,
  },
  USDG: {
    symbol: "USDG",
    address: getAddress("0xe343167631d89b6ffc58b88d6b7fb0228795491d"),
    decimals: 6,
    fallbackUsdPrice: 1.0,
  },
  WSPYX: {
    symbol: "wSPYx",
    address: getAddress("0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0"),
    decimals: 18,
    fallbackUsdPrice: 747.0,
  },
} as const satisfies Record<string, InkTokenInfo>;

export function findInkToken(symbol: string): InkTokenInfo | undefined {
  const key = symbol.toUpperCase() as keyof typeof INK_TOKENS;
  return INK_TOKENS[key];
}

export const APPROVED_INK_CONTRACTS = {
  DEX_ROUTER: getAddress("0x1111111254eeb25477b68fb85ed929f73a960582"),
  NADO_ENDPOINT: getAddress("0x05ec92d78ed421f3d3ada77ffde167106565974e"),
  XSTOCKS_ROUTER: getAddress("0x3333333333333333333333333333333333333333"),
} as const;

export function getInkPublicClient() {
  const primary = getInkRpcUrl();
  const fallbackRpc =
    process.env.INK_FALLBACK_RPC_URL?.trim() || "https://ink-rpc.publicnode.com";
  return createPublicClient({
    chain: ink,
    transport: fallback([http(primary), http(fallbackRpc)]),
  });
}
