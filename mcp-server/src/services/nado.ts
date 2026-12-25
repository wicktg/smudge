import { encodeFunctionData, formatUnits, parseAbi, parseUnits } from "viem";
import { getEnv } from "../config/env.js";
import { APPROVED_INK_CONTRACTS, INK_CHAIN_ID } from "../config/ink.js";
import { getGuardrailStore } from "../db/guardrails.js";
import { makeGuardrailError } from "../security/errors.js";
import { validateAndReserveExecution } from "../security/validator.js";
import { sendScopedTransaction } from "./signer.js";

const NADO_ORDER_ABI = parseAbi([
  "function placeOrder(string symbol, uint8 side, uint8 orderType, uint256 size, uint256 limitPrice) external",
]);

interface NadoSymbolEntry {
  type: "spot" | "perp";
  product_id: number;
  symbol: string;
  trading_status: string;
}

interface NadoProductEntry {
  product_id: number;
  oracle_price_x18?: string;
  risk?: { price_x18?: string };
  config?: { token?: string };
  state?: {
    open_interest?: string;
    cumulative_funding_long_x18?: string;
  };
}

interface NadoAllProductsResponse {
  status: string;
  data?: {
    spot_products?: NadoProductEntry[];
    perp_products?: NadoProductEntry[];
  };
}

export interface LiveNadoMarket {
  productId: number;
  symbol: string;
  type: "spot" | "perp";
  tradingStatus: string;
  oraclePriceUsd: string;
  bidPriceUsd?: string;
  askPriceUsd?: string;
  fundingRate24h: string;
  fundingRate1h: string;
  openInterestBase: string | null;
  openInterestUsd: string | null;
  venue: "Nado" | "xStocks";
}

function fromX18(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    return Number(formatUnits(BigInt(raw), 18));
  } catch {
    return 0;
  }
}

function normalizeSymbolKey(s: string): string {
  return s.toUpperCase().replace(/-USDG$/i, "").replace(/-USDT0$/i, "").trim();
}

function toDefaultSubaccountHex(address: string): `0x${string}` {
  // Nado bytes32 subaccount: 20-byte EVM address + 12-byte "default" right-padded with zeros
  const clean = address.toLowerCase().replace(/^0x/, "");
  return `0x${clean}64656661756c740000000000`;
}

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return (await res.json()) as T;
}

export async function fetchLiveNadoCatalog(): Promise<{
  symbols: NadoSymbolEntry[];
  productsById: Map<number, NadoProductEntry>;
}> {
  const env = getEnv();
  const base = env.NADO_API_URL.replace(/\/$/, "");

  const [symbols, allProducts] = await Promise.all([
    fetchJsonWithTimeout<NadoSymbolEntry[]>(`${base}/symbols`),
    fetchJsonWithTimeout<NadoAllProductsResponse>(`${base}/query?type=all_products`),
  ]);

  const productsById = new Map<number, NadoProductEntry>();
  for (const p of allProducts.data?.spot_products ?? []) {
    productsById.set(p.product_id, p);
  }
  for (const p of allProducts.data?.perp_products ?? []) {
    productsById.set(p.product_id, p);
  }

  return { symbols, productsById };
}

export async function fetchLiveTokenPriceUsd(symbol: string): Promise<number | null> {
  const upper = normalizeSymbolKey(symbol);
  if (upper === "USDG" || upper === "USDC" || upper === "USDT0" || upper === "USDT") {
    return 1.0;
  }

  try {
    const { symbols, productsById } = await fetchLiveNadoCatalog();
    const candidates =
      upper === "ETH" ? ["WETH", "ETH-PERP"] : upper === "BTC" ? ["KBTC", "BTC-PERP"] : [upper];

    for (const candidate of candidates) {
      const match = symbols.find((s) => normalizeSymbolKey(s.symbol) === candidate);
      if (match) {
        const prod = productsById.get(match.product_id);
        const price = fromX18(prod?.oracle_price_x18 ?? prod?.risk?.price_x18);
        if (price > 0) return price;
      }
    }
  } catch {
    // Caller decides fallback / failure handling
  }
  return null;
}

const DEFAULT_FLAGSHIP_SYMBOLS = [
  "BTC-PERP",
  "ETH-PERP",
  "SOL-PERP",
  "HYPE-PERP",
  "wSPYx",
  "wQQQx",
  "wAAPLx",
  "wNVDAx",
  "wTSLAx",
];

export async function fetchNadoMarkets(symbolsFilter?: string[]) {
  const env = getEnv();
  const base = env.NADO_API_URL.replace(/\/$/, "");
  const archiveBase = env.NADO_ARCHIVE_URL.replace(/\/$/, "");

  const { symbols, productsById } = await fetchLiveNadoCatalog();

  let selected: NadoSymbolEntry[];
  if (symbolsFilter && symbolsFilter.length > 0) {
    const wantKeys = symbolsFilter.map(normalizeSymbolKey);
    selected = symbols.filter((s) => wantKeys.includes(normalizeSymbolKey(s.symbol)));
  } else {
    const flagshipSet = new Set(DEFAULT_FLAGSHIP_SYMBOLS.map(normalizeSymbolKey));
    selected = symbols.filter(
      (s) => s.trading_status === "live" && flagshipSet.has(normalizeSymbolKey(s.symbol))
    );
  }

  const perpIds = selected.filter((s) => s.type === "perp").map((s) => s.product_id);

  // Fetch live funding rates from Nado Archive API
  let fundingMap: Record<string, { funding_rate_x18?: string }> = {};
  if (perpIds.length > 0) {
    try {
      fundingMap = await fetchJsonWithTimeout<Record<string, { funding_rate_x18?: string }>>(
        archiveBase,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ funding_rates: { product_ids: perpIds } }),
        }
      );
    } catch {
      fundingMap = {};
    }
  }

  // Fetch live bid/ask spread for small queries (<= 10 markets)
  const bidAskMap = new Map<number, { bid: string; ask: string }>();
  if (selected.length > 0 && selected.length <= 10) {
    await Promise.all(
      selected.map(async (item) => {
        try {
          const mp = await fetchJsonWithTimeout<{
            status: string;
            data?: { bid_x18?: string; ask_x18?: string };
          }>(`${base}/query?type=market_price&product_id=${item.product_id}`);
          if (mp.data?.bid_x18 && mp.data?.ask_x18) {
            const bid = fromX18(mp.data.bid_x18);
            const ask = fromX18(mp.data.ask_x18);
            bidAskMap.set(item.product_id, {
              bid: bid > 0 ? bid.toFixed(2) : "0",
              ask: ask > 0 ? ask.toFixed(2) : "0",
            });
          }
        } catch {
          // Ignore individual quote miss
        }
      })
    );
  }

  const markets: LiveNadoMarket[] = selected.map((item) => {
    const prod = productsById.get(item.product_id);
    const oraclePrice = fromX18(prod?.oracle_price_x18 ?? prod?.risk?.price_x18);
    const openInterestBaseVal =
      item.type === "perp" && prod?.state?.open_interest
        ? fromX18(prod.state.open_interest)
        : null;

    const frEntry = fundingMap[String(item.product_id)];
    const funding24h = frEntry?.funding_rate_x18 ? fromX18(frEntry.funding_rate_x18) : 0;
    const funding1h = funding24h / 24;
    const quote = bidAskMap.get(item.product_id);

    const isXStock =
      item.symbol.startsWith("w") &&
      item.symbol.endsWith("x") &&
      !["WETH", "KBTC", "USDT0"].includes(item.symbol);

    return {
      productId: item.product_id,
      symbol: item.symbol,
      type: item.type,
      tradingStatus: item.trading_status,
      oraclePriceUsd: oraclePrice.toFixed(oraclePrice >= 100 ? 2 : 4),
      ...(quote ? { bidPriceUsd: quote.bid, askPriceUsd: quote.ask } : {}),
      fundingRate24h: item.type === "perp" ? funding24h.toFixed(6) : "0",
      fundingRate1h: item.type === "perp" ? funding1h.toFixed(7) : "0",
      openInterestBase:
        openInterestBaseVal !== null ? openInterestBaseVal.toFixed(2) : null,
      openInterestUsd:
        openInterestBaseVal !== null ? (openInterestBaseVal * oraclePrice).toFixed(2) : null,
      venue: isXStock ? "xStocks" : "Nado",
    };
  });

  return {
    chainId: INK_CHAIN_ID,
    source: base,
    fetchedAt: new Date().toISOString(),
    markets,
  };
}

interface SubaccountInfoResponse {
  status: string;
  data?: {
    subaccount: string;
    exists: boolean;
    perp_balances?: Array<{
      product_id: number;
      balance?: { amount?: string; v_quote_balance?: string };
    }>;
    spot_balances?: Array<{
      product_id: number;
      balance?: { amount?: string };
    }>;
  };
}

export async function checkNadoSubaccountExists(
  walletAddress: string
): Promise<{ known: boolean; exists: boolean; subaccount: `0x${string}` }> {
  const base = getEnv().NADO_API_URL.replace(/\/$/, "");
  const subaccount = toDefaultSubaccountHex(walletAddress);
  try {
    const subInfo = await fetchJsonWithTimeout<SubaccountInfoResponse>(
      `${base}/query?type=subaccount_info&subaccount=${subaccount}`
    );
    return {
      known: true,
      exists: Boolean(subInfo.data?.exists),
      subaccount,
    };
  } catch {
    return {
      known: false,
      exists: false,
      subaccount,
    };
  }
}

export async function fetchInkPositions(walletAddress: string) {
  const base = getEnv().NADO_API_URL.replace(/\/$/, "");
  const subaccount = toDefaultSubaccountHex(walletAddress);

  const [{ symbols, productsById }, subInfo] = await Promise.all([
    fetchLiveNadoCatalog(),
    fetchJsonWithTimeout<SubaccountInfoResponse>(
      `${base}/query?type=subaccount_info&subaccount=${subaccount}`
    ),
  ]);

  const symById = new Map<number, NadoSymbolEntry>();
  for (const s of symbols) symById.set(s.product_id, s);

  const positions: Array<Record<string, unknown>> = [];

  for (const pb of subInfo.data?.perp_balances ?? []) {
    const rawAmt = pb.balance?.amount;
    if (!rawAmt || rawAmt === "0") continue;
    const sizeSigned = fromX18(rawAmt);
    if (sizeSigned === 0) continue;

    const meta = symById.get(pb.product_id);
    const prod = productsById.get(pb.product_id);
    const markPrice = fromX18(prod?.oracle_price_x18 ?? prod?.risk?.price_x18);
    const vQuote = fromX18(pb.balance?.v_quote_balance);
    const entryPrice = Math.abs(vQuote / sizeSigned);
    const unrealizedPnl = sizeSigned * markPrice + vQuote;

    positions.push({
      productId: pb.product_id,
      market: meta?.symbol ?? `PERP-${pb.product_id}`,
      venue: "Nado",
      type: "perp",
      side: sizeSigned > 0 ? "long" : "short",
      size: Math.abs(sizeSigned).toFixed(4),
      entryPriceUsd: entryPrice.toFixed(2),
      markPriceUsd: markPrice.toFixed(2),
      unrealizedPnlUsd: unrealizedPnl.toFixed(2),
    });
  }

  for (const sb of subInfo.data?.spot_balances ?? []) {
    const rawAmt = sb.balance?.amount;
    if (!rawAmt || rawAmt === "0") continue;
    const amt = fromX18(rawAmt);
    if (amt === 0) continue;

    const meta = symById.get(sb.product_id);
    const prod = productsById.get(sb.product_id);
    const markPrice = fromX18(prod?.oracle_price_x18 ?? prod?.risk?.price_x18);

    positions.push({
      productId: sb.product_id,
      market: meta?.symbol ?? `SPOT-${sb.product_id}`,
      venue: "Nado",
      type: "spot",
      side: amt > 0 ? "long" : "borrow",
      size: Math.abs(amt).toFixed(4),
      markPriceUsd: markPrice.toFixed(2),
      notionalUsd: (Math.abs(amt) * markPrice).toFixed(2),
    });
  }

  const subaccountExists = Boolean(subInfo.data?.exists);

  return {
    chainId: INK_CHAIN_ID,
    address: walletAddress,
    subaccount,
    subaccountExists,
    ...(subaccountExists
      ? {}
      : {
          note: "No Nado margin account found yet. Create and fund your Nado subaccount on https://app.nado.xyz using this wallet before placing Nado orders.",
        }),
    source: base,
    positions,
  };
}

export async function executeNadoOrder(params: {
  mainWallet?: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  size: number;
  limitPrice?: number;
  targetContract?: string;
}) {
  const store = getGuardrailStore();
  const session = params.mainWallet
    ? await store.getSessionForMainWallet(params.mainWallet)
    : await store.getActiveDefaultSession();

  if (session && session.status === "active") {
    const subStatus = await checkNadoSubaccountExists(session.agent_wallet_address);
    if (!subStatus.exists && (subStatus.known || !getEnv().DRY_RUN)) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_NO_SUBACCOUNT",
          "No Nado margin account found yet. Create and fund your Nado margin account on https://app.nado.xyz using your dedicated agent wallet before placing Nado orders.",
          {
            agentWalletAddress: session.agent_wallet_address,
            subaccount: subStatus.subaccount,
            nadoAppUrl: "https://app.nado.xyz",
          }
        ),
      };
    }
  }

  let livePrice: number | null = params.limitPrice ?? null;
  if (livePrice === null) {
    try {
      const { markets } = await fetchNadoMarkets([params.symbol]);
      if (markets[0]) {
        livePrice = Number(markets[0].oraclePriceUsd);
      }
    } catch {
      livePrice = null;
    }
  }

  if (livePrice === null || !Number.isFinite(livePrice) || livePrice <= 0) {
    livePrice = await fetchLiveTokenPriceUsd(params.symbol);
  }
  if (livePrice === null || !Number.isFinite(livePrice) || livePrice <= 0) {
    throw new Error(`Unable to resolve live market price for ${params.symbol} from Nado Gateway.`);
  }

  const usdNotional = Number((params.size * livePrice).toFixed(6));
  const targetContract = params.targetContract ?? APPROVED_INK_CONTRACTS.NADO_ENDPOINT;

  const check = await validateAndReserveExecution({
    toolName: "nado_place_order",
    mainWallet: params.mainWallet,
    targetContract,
    protocol: "nado",
    usdAmount: usdNotional,
    slippageBps: null,
  });

  if (!check.ok) {
    return { ok: false as const, error: check.error };
  }

  const calldata = encodeFunctionData({
    abi: NADO_ORDER_ABI,
    functionName: "placeOrder",
    args: [
      params.symbol,
      params.side === "buy" ? 0 : 1,
      params.type === "market" ? 0 : 1,
      parseUnits(String(params.size), 18),
      parseUnits(livePrice.toFixed(6), 6),
    ],
  });

  const tx = await sendScopedTransaction({
    session: check.context.session,
    toolName: "nado_place_order",
    targetContract: targetContract as `0x${string}`,
    data: calldata,
    usdAmount: usdNotional,
    slippageBps: null,
  });

  return {
    ok: true as const,
    data: {
      chainId: INK_CHAIN_ID,
      status: tx.dryRun ? "simulated_open" : "open",
      dryRun: tx.dryRun,
      symbol: params.symbol,
      side: params.side,
      type: params.type,
      size: String(params.size),
      effectivePriceUsd: livePrice.toFixed(2),
      notionalUsd: usdNotional.toFixed(2),
      remainingDailyUsd: check.context.remainingDailyUsd.toFixed(2),
      signerAddress: tx.signerAddress,
      txHash: tx.txHash,
    },
  };
}
