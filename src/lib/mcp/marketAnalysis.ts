import { formatUnits } from "viem";
import { getNadoApiUrl, INK_CHAIN_ID } from "./config";

export type CandleInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

const INTERVAL_MS: Record<CandleInterval, number> = {
  "1m": 60_000,
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 3_600_000,
  "4h": 4 * 3_600_000,
  "1d": 86_400_000,
};

const REFERENCE_INFO_URL =
  process.env.MARKET_DATA_INFO_URL?.trim() || "https://api.hyperliquid.xyz/info";

interface RefUniverseAsset {
  name: string;
  szDecimals: number;
  maxLeverage?: number;
  onlyIsolated?: boolean;
}

interface RefAssetCtx {
  funding?: string;
  openInterest?: string;
  prevDayPx?: string;
  dayNtlVlm?: string;
  dayBaseVlm?: string;
  premium?: string;
  oraclePx?: string;
  markPx?: string;
  midPx?: string;
  impactPxs?: [string, string] | null;
}

interface RefCandle {
  t: number;
  T: number;
  s: string;
  i: string;
  o: string;
  c: string;
  h: string;
  l: string;
  v: string;
  n: number;
}

interface RefL2Level {
  px: string;
  sz: string;
  n: number;
}

interface RefL2Book {
  coin: string;
  time: number;
  levels: [RefL2Level[], RefL2Level[]];
}

interface RefFundingEntry {
  coin: string;
  fundingRate: string;
  premium: string;
  time: number;
}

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
  state?: { open_interest?: string };
}

interface NadoLiquidityResponse {
  status: string;
  data?: {
    product_id: number;
    timestamp?: string;
    bids: [string, string][];
    asks: [string, string][];
  };
}

function fromX18(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    return Number(formatUnits(BigInt(raw), 18));
  } catch {
    return 0;
  }
}

function normalizeBaseCoin(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/-(PERP|USDG|USDT0|USDC|USD)$/i, "")
    .replace(/\/(USDG|USDT0|USDC|USD)$/i, "");
  const upper = cleaned.toUpperCase();
  if (upper === "WETH") return "ETH";
  if (upper === "KBTC" || upper === "WBTC") return "BTC";
  if (upper === "XAUT0") return "XAUT";
  return cleaned;
}

function normalizeNadoKey(raw: string): string {
  return raw.toUpperCase().replace(/-USDG$/i, "").replace(/-USDT0$/i, "").trim();
}

async function postInfoJson<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(REFERENCE_INFO_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    throw new Error(`Market info HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

async function getJsonWithTimeout<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return (await res.json()) as T;
}

function computeEma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    const val = values[i];
    if (val === undefined) continue;
    ema = val * k + ema * (1 - k);
  }
  return ema;
}

function computeRsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const curr = closes[i];
    const prev = closes[i - 1];
    if (curr === undefined || prev === undefined) continue;
    const diff = curr - prev;
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  for (let i = period + 1; i < closes.length; i++) {
    const curr = closes[i];
    const prev = closes[i - 1];
    if (curr === undefined || prev === undefined) continue;
    const diff = curr - prev;
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeAtr(
  candles: Array<{ high: number; low: number; close: number }>,
  period = 14
): number | null {
  if (candles.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    if (!curr || !prev) continue;
    const prevClose = prev.close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trs.push(tr);
  }
  if (trs.length < period) return null;
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    const trVal = trs[i];
    if (trVal === undefined) continue;
    atr = (atr * (period - 1) + trVal) / period;
  }
  return atr;
}

function summarizeBookLevels(
  bids: Array<{ px: number; sz: number; orders?: number }>,
  asks: Array<{ px: number; sz: number; orders?: number }>,
  depthLimit: number
) {
  const bestBid = bids[0]?.px ?? 0;
  const bestAsk = asks[0]?.px ?? 0;
  const midPrice = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : bestBid || bestAsk;
  const spreadUsd = bestBid > 0 && bestAsk > 0 ? bestAsk - bestBid : 0;
  const spreadBps = midPrice > 0 ? (spreadUsd / midPrice) * 10_000 : 0;

  let bidDepth05PctUsd = 0;
  let askDepth05PctUsd = 0;
  let bidDepth2PctUsd = 0;
  let askDepth2PctUsd = 0;

  const formattedBids = bids.map((b) => {
    const notionalUsd = b.px * b.sz;
    if (midPrice > 0) {
      const dist = (midPrice - b.px) / midPrice;
      if (dist <= 0.005) bidDepth05PctUsd += notionalUsd;
      if (dist <= 0.02) bidDepth2PctUsd += notionalUsd;
    }
    return {
      price: b.px,
      size: b.sz,
      notionalUsd: Number(notionalUsd.toFixed(2)),
      ...(b.orders !== undefined ? { orders: b.orders } : {}),
    };
  });

  const formattedAsks = asks.map((a) => {
    const notionalUsd = a.px * a.sz;
    if (midPrice > 0) {
      const dist = (a.px - midPrice) / midPrice;
      if (dist <= 0.005) askDepth05PctUsd += notionalUsd;
      if (dist <= 0.02) askDepth2PctUsd += notionalUsd;
    }
    return {
      price: a.px,
      size: a.sz,
      notionalUsd: Number(notionalUsd.toFixed(2)),
      ...(a.orders !== undefined ? { orders: a.orders } : {}),
    };
  });

  const topBidWall = formattedBids.reduce<(typeof formattedBids)[number] | null>(
    (max, lvl) => (!max || lvl.notionalUsd > max.notionalUsd ? lvl : max),
    null
  );
  const topAskWall = formattedAsks.reduce<(typeof formattedAsks)[number] | null>(
    (max, lvl) => (!max || lvl.notionalUsd > max.notionalUsd ? lvl : max),
    null
  );

  const totalBookBidUsd = formattedBids.reduce((sum, l) => sum + l.notionalUsd, 0);
  const totalBookAskUsd = formattedAsks.reduce((sum, l) => sum + l.notionalUsd, 0);
  const totalBookUsd = totalBookBidUsd + totalBookAskUsd;
  const bidImbalancePct = totalBookUsd > 0 ? (totalBookBidUsd / totalBookUsd) * 100 : 50;

  return {
    bestBid,
    bestAsk,
    midPrice: Number(midPrice.toFixed(6)),
    spreadUsd: Number(spreadUsd.toFixed(6)),
    spreadBps: Number(spreadBps.toFixed(3)),
    bidImbalancePct: Number(bidImbalancePct.toFixed(2)),
    depthWithin05PctUsd: {
      bids: Number(bidDepth05PctUsd.toFixed(2)),
      asks: Number(askDepth05PctUsd.toFixed(2)),
    },
    depthWithin2PctUsd: {
      bids: Number(bidDepth2PctUsd.toFixed(2)),
      asks: Number(askDepth2PctUsd.toFixed(2)),
    },
    largestBidWall: topBidWall,
    largestAskWall: topAskWall,
    bids: formattedBids.slice(0, depthLimit),
    asks: formattedAsks.slice(0, depthLimit),
  };
}

export async function fetchMarketAnalysis(params: {
  symbol: string;
  interval?: CandleInterval;
  candleLimit?: number;
  depthLevels?: number;
}) {
  const interval: CandleInterval = params.interval ?? "1h";
  const candleLimit = Math.min(Math.max(params.candleLimit ?? 48, 10), 200);
  const depthLevels = Math.min(Math.max(params.depthLevels ?? 12, 5), 20);
  const nadoBase = getNadoApiUrl();

  const candidateCoin = normalizeBaseCoin(params.symbol);
  const nadoWantedKey = normalizeNadoKey(params.symbol);

  // 1. Resolve market universes in parallel (reference market feed + Nado catalog)
  const [metaTuple, nadoCatalog] = await Promise.all([
    postInfoJson<[{ universe: RefUniverseAsset[] }, RefAssetCtx[]]>({
      type: "metaAndAssetCtxs",
    }).catch(() => null),
    Promise.all([
      getJsonWithTimeout<NadoSymbolEntry[]>(`${nadoBase}/symbols`),
      getJsonWithTimeout<{
        data?: { spot_products?: NadoProductEntry[]; perp_products?: NadoProductEntry[] };
      }>(`${nadoBase}/query?type=all_products`),
    ]).catch(() => null),
  ]);

  let refCoin: string | null = null;
  let refAssetMeta: RefUniverseAsset | null = null;
  let refAssetCtx: RefAssetCtx | null = null;

  if (metaTuple && Array.isArray(metaTuple) && metaTuple[0]?.universe) {
    const universe = metaTuple[0].universe;
    const ctxs = metaTuple[1] ?? [];
    const upperWanted = candidateCoin.toUpperCase();
    const candidates = [upperWanted, `K${upperWanted}`];

    let idx = universe.findIndex((u) => u.name.toUpperCase() === upperWanted);
    if (idx === -1) {
      idx = universe.findIndex((u) => candidates.includes(u.name.toUpperCase()));
    }
    const matchedMeta = idx >= 0 ? universe[idx] : undefined;
    if (matchedMeta) {
      refAssetMeta = matchedMeta;
      refAssetCtx = ctxs[idx] ?? null;
      refCoin = matchedMeta.name;
    }
  }

  let nadoEntry: NadoSymbolEntry | null = null;
  let nadoProd: NadoProductEntry | null = null;
  if (nadoCatalog) {
    const [symbols, allProducts] = nadoCatalog;
    const exact = params.symbol.trim().toLowerCase();
    nadoEntry =
      symbols.find((s) => s.symbol.toLowerCase() === exact) ??
      symbols.find((s) => normalizeNadoKey(s.symbol) === nadoWantedKey) ??
      symbols.find((s) => normalizeNadoKey(s.symbol) === `${candidateCoin.toUpperCase()}-PERP`) ??
      null;
    if (nadoEntry) {
      const prodMap = new Map<number, NadoProductEntry>();
      for (const p of allProducts.data?.spot_products ?? []) prodMap.set(p.product_id, p);
      for (const p of allProducts.data?.perp_products ?? []) prodMap.set(p.product_id, p);
      nadoProd = prodMap.get(nadoEntry.product_id) ?? null;
    }
  }

  if (!refCoin && !nadoEntry) {
    throw new Error(`Market "${params.symbol}" was not found across live feeds.`);
  }

  const now = Date.now();
  const fetchCount = Math.max(candleLimit, 65);
  const candleStart = now - fetchCount * INTERVAL_MS[interval];
  const fundingStart = now - 24 * 3_600_000;

  const [candlesRaw, refBookRaw, fundingRaw, nadoBookRaw] = await Promise.all([
    refCoin
      ? postInfoJson<RefCandle[]>({
          type: "candleSnapshot",
          req: { coin: refCoin, interval, startTime: candleStart, endTime: now },
        }).catch(() => [])
      : Promise.resolve<RefCandle[]>([]),
    refCoin
      ? postInfoJson<RefL2Book>({
          type: "l2Book",
          coin: refCoin,
        }).catch(() => null)
      : Promise.resolve<RefL2Book | null>(null),
    refCoin
      ? postInfoJson<RefFundingEntry[]>({
          type: "fundingHistory",
          coin: refCoin,
          startTime: fundingStart,
          endTime: now,
        }).catch(() => [])
      : Promise.resolve<RefFundingEntry[]>([]),
    nadoEntry
      ? getJsonWithTimeout<NadoLiquidityResponse>(
          `${nadoBase}/query?type=market_liquidity&product_id=${nadoEntry.product_id}&depth=20`
        ).catch(() => null)
      : Promise.resolve<NadoLiquidityResponse | null>(null),
  ]);

  const parsedCandles = candlesRaw.map((c) => ({
    openTime: c.t,
    closeTime: c.T,
    timeIso: new Date(c.t).toISOString(),
    open: Number(c.o),
    high: Number(c.h),
    low: Number(c.l),
    close: Number(c.c),
    volumeBase: Number(c.v),
    trades: c.n,
  }));

  const closes = parsedCandles.map((c) => c.close);
  const ema9 = computeEma(closes, 9);
  const ema21 = computeEma(closes, 21);
  const ema50 = computeEma(closes, 50);
  const rsi14 = computeRsi(closes, 14);
  const atr14 = computeAtr(parsedCandles, 14);
  const latestClose = closes.length > 0 ? (closes[closes.length - 1] ?? null) : null;
  const periodHigh = parsedCandles.length > 0 ? Math.max(...parsedCandles.map((c) => c.high)) : null;
  const periodLow = parsedCandles.length > 0 ? Math.min(...parsedCandles.map((c) => c.low)) : null;

  let volumeTrendPct: number | null = null;
  if (parsedCandles.length >= 10) {
    const half = Math.floor(parsedCandles.length / 2);
    const prevVol =
      parsedCandles.slice(0, half).reduce((s, c) => s + c.volumeBase, 0) / half;
    const recentVol =
      parsedCandles.slice(half).reduce((s, c) => s + c.volumeBase, 0) /
      (parsedCandles.length - half);
    if (prevVol > 0) volumeTrendPct = ((recentVol - prevVol) / prevVol) * 100;
  }

  let trendBias: "bullish" | "bearish" | "neutral" = "neutral";
  if (latestClose !== null && ema9 !== null && ema21 !== null) {
    if (latestClose > ema9 && ema9 > ema21) trendBias = "bullish";
    else if (latestClose < ema9 && ema9 < ema21) trendBias = "bearish";
  }

  const refOrderbook = refBookRaw?.levels
    ? summarizeBookLevels(
        (refBookRaw.levels[0] ?? []).map((l) => ({
          px: Number(l.px),
          sz: Number(l.sz),
          orders: l.n,
        })),
        (refBookRaw.levels[1] ?? []).map((l) => ({
          px: Number(l.px),
          sz: Number(l.sz),
          orders: l.n,
        })),
        depthLevels
      )
    : null;

  const nadoOrderbook = nadoBookRaw?.data
    ? {
        productId: nadoEntry?.product_id,
        symbol: nadoEntry?.symbol,
        ...summarizeBookLevels(
          (nadoBookRaw.data.bids ?? []).map(([px, sz]) => ({
            px: fromX18(px),
            sz: fromX18(sz),
          })),
          (nadoBookRaw.data.asks ?? []).map(([px, sz]) => ({
            px: fromX18(px),
            sz: fromX18(sz),
          })),
          depthLevels
        ),
      }
    : null;

  const markPx = refAssetCtx?.markPx ? Number(refAssetCtx.markPx) : null;
  const oraclePx = refAssetCtx?.oraclePx ? Number(refAssetCtx.oraclePx) : null;
  const prevDayPx = refAssetCtx?.prevDayPx ? Number(refAssetCtx.prevDayPx) : null;
  const dayChangePct =
    markPx && prevDayPx && prevDayPx > 0 ? ((markPx - prevDayPx) / prevDayPx) * 100 : null;
  const openInterestBase = refAssetCtx?.openInterest ? Number(refAssetCtx.openInterest) : null;
  const openInterestUsd =
    openInterestBase !== null && oraclePx !== null ? openInterestBase * oraclePx : null;
  const dayVolumeUsd = refAssetCtx?.dayNtlVlm ? Number(refAssetCtx.dayNtlVlm) : null;
  const currentFunding1h = refAssetCtx?.funding ? Number(refAssetCtx.funding) : null;
  const avg24hFunding1h =
    fundingRaw.length > 0
      ? fundingRaw.reduce((sum, f) => sum + Number(f.fundingRate), 0) / fundingRaw.length
      : null;

  const nadoOracle = nadoProd ? fromX18(nadoProd.oracle_price_x18 ?? nadoProd.risk?.price_x18) : null;
  const nadoOiBase = nadoProd?.state?.open_interest ? fromX18(nadoProd.state.open_interest) : null;

  return {
    chainId: INK_CHAIN_ID,
    source: "smudge-market-intelligence",
    queriedSymbol: params.symbol,
    resolvedSymbol: refCoin ?? nadoEntry?.symbol ?? params.symbol,
    fetchedAt: new Date().toISOString(),
    technicalAnalysis: {
      interval,
      candlesAnalyzed: parsedCandles.length,
      trendBias,
      latestPrice: latestClose,
      ema9: ema9 !== null ? Number(ema9.toFixed(6)) : null,
      ema21: ema21 !== null ? Number(ema21.toFixed(6)) : null,
      ema50: ema50 !== null ? Number(ema50.toFixed(6)) : null,
      rsi14: rsi14 !== null ? Number(rsi14.toFixed(2)) : null,
      atr14: atr14 !== null ? Number(atr14.toFixed(6)) : null,
      atrPct:
        atr14 !== null && latestClose && latestClose > 0
          ? Number(((atr14 / latestClose) * 100).toFixed(3))
          : null,
      periodHigh,
      periodLow,
      volumeTrendPct: volumeTrendPct !== null ? Number(volumeTrendPct.toFixed(2)) : null,
      recentCandles: parsedCandles.slice(-candleLimit),
    },
    fundamentalsAndDerivatives: {
      markPriceUsd: markPx ?? nadoOracle,
      oraclePriceUsd: oraclePx ?? nadoOracle,
      prevDayPriceUsd: prevDayPx,
      change24hPct: dayChangePct !== null ? Number(dayChangePct.toFixed(2)) : null,
      premiumPct:
        refAssetCtx?.premium !== undefined
          ? Number((Number(refAssetCtx.premium) * 100).toFixed(4))
          : null,
      dayNotionalVolumeUsd:
        dayVolumeUsd !== null ? Number(dayVolumeUsd.toFixed(2)) : null,
      openInterestBase: openInterestBase ?? nadoOiBase,
      openInterestUsd:
        openInterestUsd !== null
          ? Number(openInterestUsd.toFixed(2))
          : nadoOiBase !== null && nadoOracle !== null
            ? Number((nadoOiBase * nadoOracle).toFixed(2))
            : null,
      oiToVolumeRatio:
        openInterestUsd !== null && dayVolumeUsd && dayVolumeUsd > 0
          ? Number((openInterestUsd / dayVolumeUsd).toFixed(3))
          : null,
      maxLeverage: refAssetMeta?.maxLeverage ?? null,
      fundingRate1hPct:
        currentFunding1h !== null ? Number((currentFunding1h * 100).toFixed(5)) : null,
      fundingAnnualizedPct:
        currentFunding1h !== null ? Number((currentFunding1h * 24 * 365 * 100).toFixed(2)) : null,
      avg24hFunding1hPct:
        avg24hFunding1h !== null ? Number((avg24hFunding1h * 100).toFixed(5)) : null,
      impactPricesUsd: refAssetCtx?.impactPxs ?? null,
      recentFundingHistory: fundingRaw.slice(-8).map((f) => ({
        timeIso: new Date(f.time).toISOString(),
        fundingRate1hPct: Number((Number(f.fundingRate) * 100).toFixed(5)),
        premiumPct: Number((Number(f.premium) * 100).toFixed(4)),
      })),
    },
    liquidityAndOrderbooks: {
      deepMarketOrderbook: refOrderbook,
      nadoExecutionOrderbook: nadoOrderbook,
    },
  };
}
