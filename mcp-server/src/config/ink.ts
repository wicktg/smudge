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
  USDC: {
    symbol: "USDC",
    address: getAddress("0x2d270e6886d130d724215a266106e6832161eaed"),
    decimals: 6,
    approxUsdPrice: 1.0,
  },
  KBTC: {
    symbol: "KBTC",
    address: getAddress("0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98"),
    decimals: 8,
    approxUsdPrice: 88000.0,
  },
  WSPYX: {
    symbol: "wSPYx",
    address: getAddress("0xe7e553cd128f0011777323a0b44a7b96ea1cb540"),
    decimals: 18,
    approxUsdPrice: 590.0,
  },
} as const satisfies Record<string, InkTokenInfo>;

export function findInkToken(symbol: string): InkTokenInfo | undefined {
  const key = symbol.toUpperCase() as keyof typeof INK_TOKENS;
  return INK_TOKENS[key];
}

export const APPROVED_INK_CONTRACTS = {
  // KyberSwap MetaAggregationRouterV2 on Ink Chain (57073)
  DEX_ROUTER: getAddress("0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"),
  // Live Nado Ink Chain (57073) Endpoint contract from /query?type=contracts
  NADO_ENDPOINT: getAddress("0x05ec92d78ed421f3d3ada77ffde167106565974e"),
  // KyberSwap MetaAggregationRouterV2 on Ink Chain (57073) for on-chain xStocks swaps
  XSTOCKS_ROUTER: getAddress("0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"),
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
