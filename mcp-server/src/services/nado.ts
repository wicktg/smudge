import { createHash } from "node:crypto";
import { formatUnits, getAddress, parseUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { getEnv } from "../config/env.js";
import { APPROVED_INK_CONTRACTS, INK_CHAIN_ID } from "../config/ink.js";
import { getGuardrailStore } from "../db/guardrails.js";
import { decryptPrivateKey } from "../security/crypto.js";
import { makeGuardrailError, sanitizeErrorMessage } from "../security/errors.js";
import { validateAndReserveExecution } from "../security/validator.js";

const ONE_E18 = BigInt("1000000000000000000");

interface NadoSymbolEntry {
  type: "spot" | "perp";
  product_id: number;
  symbol: string;
  trading_status: string;
  price_increment_x18?: string;
  size_increment?: string;
  min_size?: string;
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

function getOrderVerifyingContract(productId: number): Address {
  const hex = BigInt(productId).toString(16).padStart(40, "0");
  return getAddress(`0x${hex}`);
}

function genOrderNonce(): bigint {
  const recvTimeMs = BigInt(Date.now() + 90_000);
  const randomSuffix = BigInt(Math.floor(Math.random() * 1000));
  return (recvTimeMs << BigInt(20)) + randomSuffix;
}

function roundToIncrement(value: bigint, increment: bigint, roundUp: boolean): bigint {
  if (increment <= BigInt(0)) return value;
  const rem = value % increment;
  if (rem === BigInt(0)) return value;
  if (roundUp) return value - rem + increment;
  const floored = value - rem;
  return floored > BigInt(0) ? floored : increment;
}

export async function executeNadoOrder(params: {
  mainWallet?: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  size: number;
  limitPrice?: number;
  postOnly?: boolean;
  targetContract?: string;
}) {
  const env = getEnv();
  const dryRun = env.DRY_RUN;
  const base = env.NADO_API_URL.replace(/\/$/, "");
  const store = getGuardrailStore();
  const session = params.mainWallet
    ? await store.getSessionForMainWallet(params.mainWallet)
    : await store.getActiveDefaultSession();

  if (session && session.status === "active") {
    const subStatus = await checkNadoSubaccountExists(session.agent_wallet_address);
    if (!subStatus.exists && (subStatus.known || !dryRun)) {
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

  let symEntry: NadoSymbolEntry | undefined;
  let oraclePriceNum = 0;

  try {
    const { symbols, productsById } = await fetchLiveNadoCatalog();
    const wantedExact = params.symbol.trim().toLowerCase();
    const wantedNorm = normalizeSymbolKey(params.symbol);
    symEntry =
      symbols.find((s) => s.symbol.toLowerCase() === wantedExact) ??
      symbols.find((s) => normalizeSymbolKey(s.symbol) === wantedNorm);

    if (!symEntry) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_UNKNOWN_SYMBOL",
          `Unknown Nado symbol "${params.symbol}". Call nado_get_markets to list live products.`,
          { symbol: params.symbol }
        ),
      };
    }

    if (symEntry.trading_status !== "live") {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_MARKET_NOT_LIVE",
          `${symEntry.symbol} is currently "${symEntry.trading_status}" on Nado and cannot accept new orders.`,
          { symbol: symEntry.symbol, tradingStatus: symEntry.trading_status }
        ),
      };
    }

    const prod = productsById.get(symEntry.product_id);
    oraclePriceNum = fromX18(prod?.oracle_price_x18 ?? prod?.risk?.price_x18);
  } catch (err) {
    if (!dryRun || !params.limitPrice) {
      throw err;
    }
    symEntry = {
      type: "perp",
      product_id: 4,
      symbol: params.symbol,
      trading_status: "live",
      price_increment_x18: "10000000000000000",
      size_increment: "1000000000000000",
      min_size: "100000000000000000000",
    };
    oraclePriceNum = params.limitPrice;
  }

  const sizeIncrement = BigInt(symEntry.size_increment ?? "1000000000000000");
  const priceIncrementX18 = BigInt(symEntry.price_increment_x18 ?? "10000000000000000");
  const minSizeX18 = BigInt(symEntry.min_size ?? "0");

  const rawAmountX18 = parseUnits(params.size.toFixed(18), 18);
  if (sizeIncrement > BigInt(0) && rawAmountX18 < sizeIncrement) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_NADO_INVALID_SIZE",
        `Order size ${params.size} is below Nado's minimum size step (${formatUnits(sizeIncrement, 18)}) for ${symEntry.symbol}.`,
        {
          symbol: symEntry.symbol,
          sizeIncrement: formatUnits(sizeIncrement, 18),
        }
      ),
    };
  }
  const absAmountX18 = roundToIncrement(rawAmountX18, sizeIncrement, false);
  const signedAmountX18 = params.side === "buy" ? absAmountX18 : -absAmountX18;
  const effectiveSizeStr = formatUnits(absAmountX18, 18);

  let rawPriceX18: bigint;
  if (params.type === "limit") {
    if (!params.limitPrice || !Number.isFinite(params.limitPrice) || params.limitPrice <= 0) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "INVALID_ORDER_PARAMS",
          "limitPrice must be a positive number when order type is 'limit'."
        ),
      };
    }
    rawPriceX18 = parseUnits(params.limitPrice.toFixed(18), 18);
  } else {
    let refPriceX18 = BigInt(0);
    try {
      const mp = await fetchJsonWithTimeout<{
        status: string;
        data?: { bid_x18?: string; ask_x18?: string };
      }>(`${base}/query?type=market_price&product_id=${symEntry.product_id}`);
      const quoteStr = params.side === "buy" ? mp.data?.ask_x18 : mp.data?.bid_x18;
      if (quoteStr) refPriceX18 = BigInt(quoteStr);
    } catch {
      refPriceX18 = BigInt(0);
    }
    if (refPriceX18 <= BigInt(0) && oraclePriceNum > 0) {
      refPriceX18 = parseUnits(oraclePriceNum.toFixed(18), 18);
    }
    if (refPriceX18 <= BigInt(0)) {
      throw new Error(`Unable to resolve live market price for ${symEntry.symbol} from Nado Gateway.`);
    }
    rawPriceX18 =
      params.side === "buy"
        ? (refPriceX18 * BigInt(1005)) / BigInt(1000)
        : (refPriceX18 * BigInt(995)) / BigInt(1000);
  }

  const priceX18 = roundToIncrement(rawPriceX18, priceIncrementX18, params.side === "buy");
  const effectivePriceUsdNum = Number(formatUnits(priceX18, 18));
  const orderNotionalX18 = (absAmountX18 * priceX18) / ONE_E18;

  if (minSizeX18 > BigInt(0) && orderNotionalX18 < minSizeX18) {
    const actualUsd = Number(formatUnits(orderNotionalX18, 18));
    const minUsd = Number(formatUnits(minSizeX18, 18));
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_NADO_MIN_SIZE",
        `Order notional ($${actualUsd.toFixed(2)}) is below Nado's minimum order notional of $${minUsd.toFixed(2)} for ${symEntry.symbol}. Increase size or limitPrice so size * price >= $${minUsd.toFixed(2)}.`,
        {
          symbol: symEntry.symbol,
          orderNotionalUsd: actualUsd.toFixed(2),
          minimumNotionalUsd: minUsd.toFixed(2),
        }
      ),
    };
  }

  const usdNotional = Number(formatUnits(orderNotionalX18, 18));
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

  const checkedSession = check.context.session;
  const sender = toDefaultSubaccountHex(checkedSession.agent_wallet_address);
  const verifyingContract = getOrderVerifyingContract(symEntry.product_id);
  const expiration = BigInt(
    Math.floor(Date.now() / 1000) + (params.type === "market" ? 1000 : 86400 * 30)
  );
  const nonce = genOrderNonce();
  const appendix =
    params.type === "market"
      ? (BigInt(2) << BigInt(9)) | BigInt(1)
      : params.postOnly
        ? (BigInt(3) << BigInt(9)) | BigInt(1)
        : BigInt(1);

  let decryptedKey: Hex | null = decryptPrivateKey(checkedSession.encrypted_agent_private_key);
  const account = privateKeyToAccount(decryptedKey);
  decryptedKey = null;

  if (account.address.toLowerCase() !== checkedSession.agent_wallet_address.toLowerCase()) {
    await store.refundSpend(checkedSession.id, usdNotional);
    throw new Error("Scoped key integrity check failed.");
  }

  const signature = await account.signTypedData({
    domain: {
      name: "Nado",
      version: "0.0.1",
      chainId: BigInt(INK_CHAIN_ID),
      verifyingContract,
    },
    types: {
      Order: [
        { name: "sender", type: "bytes32" },
        { name: "priceX18", type: "int128" },
        { name: "amount", type: "int128" },
        { name: "expiration", type: "uint64" },
        { name: "nonce", type: "uint64" },
        { name: "appendix", type: "uint128" },
      ],
    },
    primaryType: "Order",
    message: {
      sender,
      priceX18,
      amount: signedAmountX18,
      expiration,
      nonce,
      appendix,
    },
  });

  if (dryRun) {
    const syntheticDigest = ("0x" +
      createHash("sha256")
        .update(`${checkedSession.id}:${symEntry.product_id}:${nonce.toString()}:${signature}`)
        .digest("hex")) as Hex;

    await store.logAuditEvent({
      sessionId: checkedSession.id,
      toolName: "nado_place_order",
      targetContract,
      usdAmount: usdNotional,
      decision: "approved",
      txHash: syntheticDigest,
    });

    return {
      ok: true as const,
      data: {
        chainId: INK_CHAIN_ID,
        venue: "Nado",
        status: "simulated_open",
        dryRun: true,
        productId: symEntry.product_id,
        symbol: symEntry.symbol,
        side: params.side,
        type: params.type,
        size: effectiveSizeStr,
        effectivePriceUsd: effectivePriceUsdNum.toFixed(2),
        notionalUsd: usdNotional.toFixed(2),
        remainingDailyUsd: check.context.remainingDailyUsd.toFixed(2),
        signerAddress: account.address,
        orderDigest: syntheticDigest,
      },
    };
  }

  try {
    const res = await fetch(`${base}/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        place_order: {
          product_id: symEntry.product_id,
          order: {
            sender,
            priceX18: priceX18.toString(),
            amount: signedAmountX18.toString(),
            expiration: expiration.toString(),
            nonce: nonce.toString(),
            appendix: appendix.toString(),
          },
          signature,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    const rawText = await res.text();
    let parsed: {
      status?: string;
      data?: { digest?: string };
      error?: string;
      error_code?: number;
    } = {};
    try {
      parsed = JSON.parse(rawText) as typeof parsed;
    } catch {
      parsed = {};
    }

    if (!res.ok || parsed.status !== "success") {
      await store.refundSpend(checkedSession.id, usdNotional);
      const errMsg = sanitizeErrorMessage(
        parsed.error || rawText || `Nado Gateway returned HTTP ${res.status}`
      );
      await store.logAuditEvent({
        sessionId: checkedSession.id,
        toolName: "nado_place_order",
        targetContract,
        usdAmount: usdNotional,
        decision: "failed",
        blockReason: errMsg,
      });

      return {
        ok: false as const,
        error: makeGuardrailError("NADO_EXECUTE_ERROR", errMsg, {
          productId: symEntry.product_id,
          symbol: symEntry.symbol,
          ...(parsed.error_code !== undefined ? { nadoErrorCode: parsed.error_code } : {}),
          agentWalletAddress: account.address,
        }),
      };
    }

    const digest = parsed.data?.digest ?? "";
    await store.logAuditEvent({
      sessionId: checkedSession.id,
      toolName: "nado_place_order",
      targetContract,
      usdAmount: usdNotional,
      decision: "approved",
      txHash: digest || undefined,
    });

    return {
      ok: true as const,
      data: {
        chainId: INK_CHAIN_ID,
        venue: "Nado",
        status: params.type === "market" ? "filled_or_submitted" : "open",
        dryRun: false,
        productId: symEntry.product_id,
        symbol: symEntry.symbol,
        side: params.side,
        type: params.type,
        size: effectiveSizeStr,
        effectivePriceUsd: effectivePriceUsdNum.toFixed(2),
        notionalUsd: usdNotional.toFixed(2),
        remainingDailyUsd: check.context.remainingDailyUsd.toFixed(2),
        signerAddress: account.address,
        orderDigest: digest,
      },
    };
  } catch (err) {
    await store.refundSpend(checkedSession.id, usdNotional);
    const cleanMsg = sanitizeErrorMessage(err);
    await store.logAuditEvent({
      sessionId: checkedSession.id,
      toolName: "nado_place_order",
      targetContract,
      usdAmount: usdNotional,
      decision: "failed",
      blockReason: cleanMsg,
    });
    return {
      ok: false as const,
      error: makeGuardrailError("NADO_EXECUTE_ERROR", cleanMsg, {
        productId: symEntry.product_id,
        symbol: symEntry.symbol,
      }),
    };
  }
}

export async function cancelNadoProductOrders(params: {
  symbol: string;
  mainWallet?: string;
}) {
  const env = getEnv();
  const dryRun = env.DRY_RUN;
  const base = env.NADO_API_URL.replace(/\/$/, "");
  const store = getGuardrailStore();
  const session = params.mainWallet
    ? await store.getSessionForMainWallet(params.mainWallet)
    : await store.getActiveDefaultSession();

  if (!session || session.status !== "active") {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_WALLET_NOT_CONNECTED",
        "No active dedicated agent wallet connected."
      ),
    };
  }

  let productId = 4;
  let resolvedSymbol = params.symbol;
  try {
    const { symbols } = await fetchLiveNadoCatalog();
    const wantedExact = params.symbol.trim().toLowerCase();
    const wantedNorm = normalizeSymbolKey(params.symbol);
    const match =
      symbols.find((s) => s.symbol.toLowerCase() === wantedExact) ??
      symbols.find((s) => normalizeSymbolKey(s.symbol) === wantedNorm);
    if (!match) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_UNKNOWN_SYMBOL",
          `Unknown Nado symbol "${params.symbol}".`
        ),
      };
    }
    productId = match.product_id;
    resolvedSymbol = match.symbol;
  } catch (err) {
    if (!dryRun) throw err;
  }

  const sender = toDefaultSubaccountHex(session.agent_wallet_address);
  const nonce = genOrderNonce();

  let rawKey: Hex | null = decryptPrivateKey(session.encrypted_agent_private_key);
  const account = privateKeyToAccount(rawKey);
  rawKey = null;

  const signature = await account.signTypedData({
    domain: {
      name: "Nado",
      version: "0.0.1",
      chainId: BigInt(INK_CHAIN_ID),
      verifyingContract: APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
    },
    types: {
      CancellationProducts: [
        { name: "sender", type: "bytes32" },
        { name: "productIds", type: "uint32[]" },
        { name: "nonce", type: "uint64" },
      ],
    },
    primaryType: "CancellationProducts",
    message: {
      sender,
      productIds: [productId],
      nonce,
    },
  });

  if (dryRun) {
    return {
      ok: true as const,
      data: {
        chainId: INK_CHAIN_ID,
        venue: "Nado",
        status: "simulated_cancelled",
        dryRun: true,
        symbol: resolvedSymbol,
        productId,
        signerAddress: account.address,
      },
    };
  }

  const res = await fetch(`${base}/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cancel_product_orders: {
        tx: {
          sender,
          productIds: [productId],
          nonce: nonce.toString(),
        },
        signature,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  const rawText = await res.text();
  let parsed: { status?: string; data?: { cancelled_orders?: unknown[] }; error?: string } = {};
  try {
    parsed = JSON.parse(rawText) as typeof parsed;
  } catch {
    parsed = {};
  }

  if (!res.ok || parsed.status !== "success") {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "NADO_CANCEL_ERROR",
        sanitizeErrorMessage(parsed.error || rawText || `Nado Gateway HTTP ${res.status}`),
        { symbol: resolvedSymbol, productId }
      ),
    };
  }

  const cancelledCount = Array.isArray(parsed.data?.cancelled_orders)
    ? parsed.data.cancelled_orders.length
    : 0;

  return {
    ok: true as const,
    data: {
      chainId: INK_CHAIN_ID,
      venue: "Nado",
      status: "cancelled",
      dryRun: false,
      symbol: resolvedSymbol,
      productId,
      cancelledOrdersCount: cancelledCount,
      signerAddress: account.address,
    },
  };
}
