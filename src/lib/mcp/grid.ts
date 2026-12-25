import { INK_CHAIN_ID } from "./config";
import { fetchMarketAnalysis, type CandleInterval } from "./marketAnalysis";
import { checkNadoSubaccountExists, executeNadoOrder } from "./nado";
import { getActiveDefaultSession, getSessionForWallet, getSupabaseClient } from "./supabase";
import { makeGuardrailError } from "./validator";

export type GridInterval = "1m" | "5m" | "15m";
export type GridMode = "neutral" | "long" | "short";
export type MarketRegime =
  | "ranging"
  | "trending_up"
  | "trending_down"
  | "too_flat"
  | "excessive_volatility"
  | "low_liquidity"
  | "insufficient_chart_data";

export interface GridCompatibilityResult {
  chainId: number;
  symbol: string;
  interval: GridInterval;
  compatible: boolean;
  regime: MarketRegime;
  compatibilityScore: number;
  currentPriceUsd: number | null;
  metrics: {
    candlesAnalyzed: number;
    rangePct: number | null;
    atrPct: number | null;
    rsi14: number | null;
    emaSpreadPct: number | null;
    efficiencyRatio: number | null;
    oscillationCrossings: number;
    spreadBps: number | null;
  };
  reasons: string[];
  recommendedConfig: {
    mode: GridMode;
    interval: GridInterval;
    lowerPriceUsd: number | null;
    upperPriceUsd: number | null;
    gridCount: number;
    estimatedStepPct: number | null;
    minPerOrderNotionalUsd: number;
    minTotalGridNotionalUsd: number;
  };
}

export async function checkGridCompatibility(params: {
  symbol: string;
  interval?: GridInterval;
  lookbackCandles?: number;
  gridCount?: number;
}): Promise<GridCompatibilityResult> {
  const interval: GridInterval = params.interval ?? "5m";
  const lookbackCandles = Math.min(Math.max(params.lookbackCandles ?? 60, 20), 120);
  const gridCount = Math.min(Math.max(params.gridCount ?? 4, 2), 12);

  const analysis = await fetchMarketAnalysis({
    symbol: params.symbol,
    interval: interval as CandleInterval,
    candleLimit: lookbackCandles,
    depthLevels: 12,
  });

  const candles = analysis.technicalAnalysis.recentCandles;
  const latestPrice =
    analysis.technicalAnalysis.latestPrice ??
    analysis.fundamentalsAndDerivatives.markPriceUsd ??
    analysis.fundamentalsAndDerivatives.oraclePriceUsd;
  const ema9 = analysis.technicalAnalysis.ema9;
  const ema21 = analysis.technicalAnalysis.ema21;
  const rsi14 = analysis.technicalAnalysis.rsi14;
  const atrPct = analysis.technicalAnalysis.atrPct;
  const periodHigh = analysis.technicalAnalysis.periodHigh;
  const periodLow = analysis.technicalAnalysis.periodLow;

  const nadoBook = analysis.liquidityAndOrderbooks.nadoExecutionOrderbook;
  const deepBook = analysis.liquidityAndOrderbooks.deepMarketOrderbook;
  const spreadBps = nadoBook?.spreadBps ?? deepBook?.spreadBps ?? null;

  const rangePct =
    periodHigh !== null && periodLow !== null && latestPrice && latestPrice > 0
      ? Number((((periodHigh - periodLow) / latestPrice) * 100).toFixed(3))
      : null;

  const emaSpreadPct =
    ema9 !== null && ema21 !== null && latestPrice && latestPrice > 0
      ? Number(((Math.abs(ema9 - ema21) / latestPrice) * 100).toFixed(3))
      : null;

  // Kaufman Efficiency Ratio (close-to-close net displacement / total path): low = mean-reverting chop
  let efficiencyRatio: number | null = null;
  let oscillationCrossings = 0;

  if (candles.length >= 10 && periodHigh !== null && periodLow !== null) {
    const first = candles[0];
    const last = candles[candles.length - 1];
    if (first && last) {
      const netMove = Math.abs(last.close - first.close);
      let pathSum = 0;
      const midRange = (periodHigh + periodLow) / 2;
      let prevSide = first.close >= midRange ? 1 : -1;

      for (let i = 1; i < candles.length; i++) {
        const curr = candles[i];
        const prev = candles[i - 1];
        if (!curr || !prev) continue;
        pathSum += Math.abs(curr.close - prev.close);
        const side = curr.close >= midRange ? 1 : -1;
        if (side !== prevSide) {
          oscillationCrossings += 1;
          prevSide = side;
        }
      }
      efficiencyRatio = Number((pathSum > 0 ? netMove / pathSum : 1).toFixed(3));
    }
  }

  const reasons: string[] = [];
  let score = 100;
  let regime: MarketRegime = "ranging";

  if (candles.length < 15 || latestPrice === null || periodHigh === null || periodLow === null) {
    regime = "insufficient_chart_data";
    score = 0;
    reasons.push(
      `Only ${candles.length} short-term (${interval}) candles available; cannot verify ranging behavior.`
    );
  } else {
    if (spreadBps !== null && spreadBps > 50) {
      regime = "low_liquidity";
      score -= 55;
      reasons.push(`Execution spread is too wide (${spreadBps.toFixed(1)} bps > 50 bps limit).`);
    } else if (spreadBps !== null && spreadBps <= 15) {
      reasons.push(`Tight orderbook spread (${spreadBps.toFixed(2)} bps) supports maker grid fills.`);
    }

    if (rangePct !== null && rangePct < 0.12) {
      regime = "too_flat";
      score -= 50;
      reasons.push(`Recent ${interval} range is too tight (${rangePct.toFixed(2)}% < 0.12%) to clear fees.`);
    } else if ((atrPct !== null && atrPct > 3.5) || (rangePct !== null && rangePct > 12)) {
      regime = "excessive_volatility";
      score -= 50;
      reasons.push(
        `Excessive short-term volatility (range ${rangePct?.toFixed(2)}%, ATR ${atrPct?.toFixed(2)}%); high risk of one-sided grid blowout.`
      );
    }

    const isStrongTrend =
      (efficiencyRatio !== null && efficiencyRatio > 0.5) ||
      (emaSpreadPct !== null && emaSpreadPct > 0.75) ||
      (rsi14 !== null && (rsi14 < 25 || rsi14 > 75));

    if (regime === "ranging" && isStrongTrend) {
      regime = (ema9 ?? 0) >= (ema21 ?? 0) ? "trending_up" : "trending_down";
      score -= 48;
      reasons.push(
        `Market is directional (${regime.replace("_", " ")}): efficiencyRatio=${efficiencyRatio}, emaSpread=${emaSpreadPct}%, RSI=${rsi14}. Neutral grids risk one-sided inventory.`
      );
    } else if (regime === "ranging") {
      if (efficiencyRatio !== null && efficiencyRatio <= 0.3) {
        reasons.push(`Mean-reverting chop detected (efficiencyRatio=${efficiencyRatio}, crossings=${oscillationCrossings}).`);
      } else if (efficiencyRatio !== null && efficiencyRatio > 0.35) {
        score -= 15;
        reasons.push(`Mild directional drift (efficiencyRatio=${efficiencyRatio}). Keep bounds tight or bias mode.`);
      }

      if (oscillationCrossings < 2) {
        score -= 22;
        reasons.push(`Low midpoint oscillation (${oscillationCrossings} crossings in ${candles.length} bars).`);
      }

      if (rsi14 !== null && rsi14 >= 38 && rsi14 <= 62) {
        reasons.push(`Balanced momentum (RSI14=${rsi14}) near range equilibrium.`);
      } else if (rsi14 !== null) {
        score -= 10;
        reasons.push(`Slightly skewed momentum (RSI14=${rsi14}).`);
      }
    }
  }

  score = Math.max(0, Math.min(100, score));
  const compatible = regime === "ranging" && score >= 55;

  let recommendedLowerPriceUsd: number | null = null;
  let recommendedUpperPriceUsd: number | null = null;
  let estimatedStepPct: number | null = null;

  if (latestPrice && periodHigh !== null && periodLow !== null) {
    const rawHalfSpan = Math.max((periodHigh - periodLow) * 0.45, latestPrice * 0.006);
    recommendedLowerPriceUsd = Number(Math.max(latestPrice - rawHalfSpan, periodLow * 0.998).toFixed(4));
    recommendedUpperPriceUsd = Number(Math.min(latestPrice + rawHalfSpan, periodHigh * 1.002).toFixed(4));
    if (recommendedUpperPriceUsd <= recommendedLowerPriceUsd) {
      recommendedLowerPriceUsd = Number((latestPrice * 0.992).toFixed(4));
      recommendedUpperPriceUsd = Number((latestPrice * 1.008).toFixed(4));
    }
    estimatedStepPct = Number(
      (((recommendedUpperPriceUsd - recommendedLowerPriceUsd) / Math.max(gridCount - 1, 1) / latestPrice) * 100).toFixed(3)
    );
  }

  return {
    chainId: INK_CHAIN_ID,
    symbol: analysis.resolvedSymbol,
    interval,
    compatible,
    regime,
    compatibilityScore: score,
    currentPriceUsd: latestPrice,
    metrics: {
      candlesAnalyzed: candles.length,
      rangePct,
      atrPct,
      rsi14,
      emaSpreadPct,
      efficiencyRatio,
      oscillationCrossings,
      spreadBps,
    },
    reasons,
    recommendedConfig: {
      mode: "neutral",
      interval,
      lowerPriceUsd: recommendedLowerPriceUsd,
      upperPriceUsd: recommendedUpperPriceUsd,
      gridCount,
      estimatedStepPct,
      minPerOrderNotionalUsd: 100,
      minTotalGridNotionalUsd: gridCount * 100,
    },
  };
}

export async function deployNadoGrid(params: {
  symbol: string;
  interval?: GridInterval;
  mode?: GridMode;
  lowerPrice?: number;
  upperPrice?: number;
  gridCount?: number;
  notionalPerOrderUsd?: number;
  orderSize?: number;
  postOnly?: boolean;
  allowIncompatibleOverride?: boolean;
  mainWallet?: string;
  baseUrl?: string;
}) {
  const interval: GridInterval = params.interval ?? "5m";
  const mode: GridMode = params.mode ?? "neutral";
  const gridCount = Math.min(Math.max(params.gridCount ?? 4, 2), 12);
  const postOnly = params.postOnly ?? true;

  // Step 1: Mandatory grid market compatibility check first
  const compatibility = await checkGridCompatibility({
    symbol: params.symbol,
    interval,
    lookbackCandles: 60,
    gridCount,
  });

  if (!compatibility.compatible && !params.allowIncompatibleOverride) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_GRID_INCOMPATIBLE",
        `Market ${params.symbol} is NOT currently compatible for grid trading on the ${interval} timeframe (regime=${compatibility.regime}, score=${compatibility.compatibilityScore}/100). ${compatibility.reasons.join(" ")}`,
        {
          compatibility,
        }
      ),
    };
  }

  // Step 2: Check active session + Nado subaccount + caps before placing any grid rung
  if (getSupabaseClient()) {
    const session = params.mainWallet
      ? await getSessionForWallet(params.mainWallet)
      : await getActiveDefaultSession();

    if (!session || session.status !== "active") {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_WALLET_NOT_CONNECTED",
          "No active dedicated agent wallet connected. Connect one via agent_connect_wallet first."
        ),
      };
    }

    const subStatus = await checkNadoSubaccountExists(session.agent_wallet_address);
    if (!subStatus.exists && subStatus.known) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_NO_SUBACCOUNT",
          "No Nado margin account found yet. Create and fund your Nado margin account on https://app.nado.xyz using your dedicated agent wallet before deploying a grid.",
          {
            agentWalletAddress: session.agent_wallet_address,
            nadoAppUrl: "https://app.nado.xyz",
          }
        ),
      };
    }

    const refPrice = compatibility.currentPriceUsd ?? params.lowerPrice ?? 0;
    const estPerRungUsd = params.orderSize
      ? params.orderSize * refPrice
      : (params.notionalPerOrderUsd ?? 105);

    if (estPerRungUsd > session.per_tx_cap_usd) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_PER_TX_CAP_EXCEEDED",
          `Estimated notional per grid level ($${estPerRungUsd.toFixed(2)}) exceeds your per-transaction cap ($${session.per_tx_cap_usd.toFixed(2)}). Increase perTxCapUsd via agent_update_limits or lower notionalPerOrderUsd.`,
          {
            estimatedPerRungUsd: Number(estPerRungUsd.toFixed(2)),
            perTxCapUsd: session.per_tx_cap_usd,
          }
        ),
      };
    }

    const remainingDaily = Math.max(session.daily_cap_usd - session.daily_spent_usd, 0);
    const estTotalUsd = estPerRungUsd * gridCount;
    if (estTotalUsd > remainingDaily) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_DAILY_CAP_EXCEEDED",
          `Total grid notional (~$${estTotalUsd.toFixed(2)} across ${gridCount} levels) exceeds your remaining daily cap ($${remainingDaily.toFixed(2)}). Reduce gridCount or raise dailyCapUsd via agent_update_limits.`,
          {
            estimatedTotalUsd: Number(estTotalUsd.toFixed(2)),
            remainingDailyUsd: Number(remainingDaily.toFixed(2)),
          }
        ),
      };
    }
  }

  const currentPrice = compatibility.currentPriceUsd;
  const lower = params.lowerPrice ?? compatibility.recommendedConfig.lowerPriceUsd;
  const upper = params.upperPrice ?? compatibility.recommendedConfig.upperPriceUsd;

  if (!lower || !upper || lower <= 0 || upper <= lower) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INVALID_GRID_BOUNDS",
        "Grid lowerPrice and upperPrice must satisfy 0 < lowerPrice < upperPrice."
      ),
    };
  }

  const notionalPerOrder = params.notionalPerOrderUsd ?? 105;
  if (!params.orderSize && notionalPerOrder < 100) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_NADO_MIN_SIZE",
        `notionalPerOrderUsd ($${notionalPerOrder.toFixed(2)}) is below Nado's $100.00 minimum per order. Set notionalPerOrderUsd >= 100.`
      ),
    };
  }

  const step = (upper - lower) / (gridCount - 1);
  const rawLevels: number[] = [];
  for (let i = 0; i < gridCount; i++) {
    rawLevels.push(Number((lower + step * i).toFixed(4)));
  }

  const rungsPlanned: Array<{ side: "buy" | "sell"; price: number; size: number }> = [];
  for (const levelPrice of rawLevels) {
    let side: "buy" | "sell";
    if (mode === "long") {
      side = currentPrice && levelPrice > currentPrice * 1.0015 ? "sell" : "buy";
    } else if (mode === "short") {
      side = currentPrice && levelPrice < currentPrice * 0.9985 ? "buy" : "sell";
    } else {
      if (currentPrice && Math.abs(levelPrice - currentPrice) / currentPrice < 0.0005 && postOnly) {
        // Avoid crossing spread on post-only neutral center rung by nudging side away from mid
        side = levelPrice <= currentPrice ? "buy" : "sell";
      } else {
        side = currentPrice && levelPrice > currentPrice ? "sell" : "buy";
      }
    }

    const size = params.orderSize ?? Number((notionalPerOrder / levelPrice).toFixed(6));
    rungsPlanned.push({ side, price: levelPrice, size });
  }

  const results: Array<{
    level: number;
    side: "buy" | "sell";
    limitPriceUsd: number;
    size: string;
    status: string;
    orderDigest?: string;
    error?: string;
  }> = [];

  let lastRemainingDailyUsd: string | null = null;
  let placedCount = 0;

  for (let idx = 0; idx < rungsPlanned.length; idx++) {
    const rung = rungsPlanned[idx];
    if (!rung) continue;

    const orderRes = await executeNadoOrder({
      mainWallet: params.mainWallet,
      symbol: params.symbol,
      side: rung.side,
      type: "limit",
      size: rung.size,
      limitPrice: rung.price,
      postOnly,
      baseUrl: params.baseUrl,
    });

    if (orderRes.ok) {
      placedCount += 1;
      lastRemainingDailyUsd = String(orderRes.data.remainingDailyUsd);
      results.push({
        level: idx + 1,
        side: rung.side,
        limitPriceUsd: Number(orderRes.data.effectivePriceUsd),
        size: String(orderRes.data.size),
        status: String(orderRes.data.status),
        orderDigest: String(orderRes.data.orderDigest),
      });
    } else {
      results.push({
        level: idx + 1,
        side: rung.side,
        limitPriceUsd: rung.price,
        size: String(rung.size),
        status: "failed",
        error: `${orderRes.error.code}: ${orderRes.error.message}`,
      });
    }
  }

  if (placedCount === 0) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GRID_DEPLOY_FAILED",
        `All ${rungsPlanned.length} grid orders failed to place. First error: ${results[0]?.error ?? "unknown"}`,
        {
          compatibility,
          rungs: results,
        }
      ),
    };
  }

  return {
    ok: true as const,
    data: {
      chainId: INK_CHAIN_ID,
      venue: "Nado",
      symbol: compatibility.symbol,
      mode,
      intervalChecked: interval,
      compatibilityScore: compatibility.compatibilityScore,
      regime: compatibility.regime,
      lowerPriceUsd: lower,
      upperPriceUsd: upper,
      postOnly,
      placedCount,
      failedCount: results.length - placedCount,
      remainingDailyUsd: lastRemainingDailyUsd,
      rungs: results,
    },
  };
}
