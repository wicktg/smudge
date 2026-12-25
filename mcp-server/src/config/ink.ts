import { createPublicClient, fallback, getAddress, http, type Address } from "viem";
import { ink } from "viem/chains";
import { getEnv } from "./env.js";

export const INK_CHAIN_ID = 57073;
export const INK_EXPLORER_URL = "https://explorer.inkonchain.com";

export interface InkTokenInfo {
  symbol: string;
  address: Address | "native";
  decimals: number;
  approxUsdPrice: number;
}

// Canonical Ink Chain token and router registry used by read-only & guardrail validation.
export const INK_TOKENS = {
  ETH: {
    symbol: "ETH",
    address: "native",
    decimals: 18,
    approxUsdPrice: 1606.5,
  },
  WETH: {
    symbol: "WETH",
    address: getAddress("0x4200000000000000000000000000000000000006"),
    decimals: 18,
    approxUsdPrice: 1606.5,
  },
  USDT0: {
    symbol: "USDT0",
    address: getAddress("0x0200c29006150606b650577bbe7b6248f58470c1"),
    decimals: 6,
    approxUsdPrice: 1.0,
  },
  USDG: {
    symbol: "USDG",
    address: getAddress("0xe343167631d89b6ffc58b88d6b7fb0228795491d"),
    decimals: 6,
    approxUsdPrice: 1.0,
  },
  WSPYX: {
    symbol: "wSPYx",
    address: getAddress("0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0"),
    decimals: 18,
    approxUsdPrice: 600.0,
  },
} as const satisfies Record<string, InkTokenInfo>;

export function findInkToken(symbol: string): InkTokenInfo | undefined {
  const key = symbol.toUpperCase() as keyof typeof INK_TOKENS;
  return INK_TOKENS[key];
}

export const APPROVED_INK_CONTRACTS = {
  DEX_ROUTER: getAddress("0x1111111254eeb25477b68fb85ed929f73a960582"),
  // Live Nado Ink Chain (57073) Endpoint contract from /query?type=contracts
  NADO_ENDPOINT: getAddress("0x05ec92d78ed421f3d3ada77ffde167106565974e"),
  XSTOCKS_ROUTER: getAddress("0x3333333333333333333333333333333333333333"),
} as const;

function buildInkPublicClient() {
  const env = getEnv();
  return createPublicClient({
    chain: ink,
    transport: fallback([http(env.INK_RPC_URL), http(env.INK_FALLBACK_RPC_URL)]),
  });
}

let cachedPublicClient: ReturnType<typeof buildInkPublicClient> | null = null;

export function getInkPublicClient() {
  if (!cachedPublicClient) {
    cachedPublicClient = buildInkPublicClient();
  }
  return cachedPublicClient;
}
