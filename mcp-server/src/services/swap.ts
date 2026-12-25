import { encodeFunctionData, parseAbi, parseUnits } from "viem";
import { APPROVED_INK_CONTRACTS, findInkToken, INK_CHAIN_ID, INK_TOKENS } from "../config/ink.js";
import { makeGuardrailError } from "../security/errors.js";
import { validateAndReserveExecution } from "../security/validator.js";
import { fetchLiveTokenPriceUsd } from "./nado.js";
import { sendScopedTransaction } from "./signer.js";

const ROUTER_SWAP_ABI = parseAbi([
  "function swapExactTokensForTokens(address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMin, address recipient) external returns (uint256)",
]);

export async function executeInkSwap(params: {
  mainWallet?: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: number;
  maxSlippageBps: number;
  targetContract?: string;
}) {
  const tokenInInfo = findInkToken(params.tokenIn);
  const tokenOutInfo = findInkToken(params.tokenOut);

  if (!tokenInInfo || !tokenOutInfo) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_UNSUPPORTED_TOKEN",
        `Unsupported token pair ${params.tokenIn} -> ${params.tokenOut} on Ink Chain (${INK_CHAIN_ID}).`
      ),
    };
  }

  const [liveInPrice, liveOutPrice] = await Promise.all([
    fetchLiveTokenPriceUsd(tokenInInfo.symbol),
    fetchLiveTokenPriceUsd(tokenOutInfo.symbol),
  ]);

  const tokenInUsd = liveInPrice ?? tokenInInfo.approxUsdPrice;
  const tokenOutUsd = liveOutPrice ?? tokenOutInfo.approxUsdPrice;

  const usdAmount = Number((params.amountIn * tokenInUsd).toFixed(6));
  const expectedOut = (usdAmount / tokenOutUsd).toFixed(6);
  const protocol = params.tokenOut.toUpperCase().includes("X") ? "xstocks" : "dex";
  const targetContract =
    params.targetContract ??
    (protocol === "xstocks" ? APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER : APPROVED_INK_CONTRACTS.DEX_ROUTER);

  const check = await validateAndReserveExecution({
    toolName: "execute_swap",
    mainWallet: params.mainWallet,
    targetContract,
    protocol,
    usdAmount,
    slippageBps: params.maxSlippageBps,
  });

  if (!check.ok) {
    return { ok: false as const, error: check.error };
  }

  const tokenInAddr =
    tokenInInfo.address === "native" ? INK_TOKENS.WETH.address : tokenInInfo.address;
  const tokenOutAddr =
    tokenOutInfo.address === "native" ? INK_TOKENS.WETH.address : tokenOutInfo.address;

  const amountInUnits = parseUnits(String(params.amountIn), tokenInInfo.decimals);
  const minOutFloat = Number(expectedOut) * (1 - params.maxSlippageBps / 10_000);
  const minOutUnits = parseUnits(minOutFloat.toFixed(Math.min(tokenOutInfo.decimals, 6)), tokenOutInfo.decimals);

  const calldata = encodeFunctionData({
    abi: ROUTER_SWAP_ABI,
    functionName: "swapExactTokensForTokens",
    args: [
      tokenInAddr as `0x${string}`,
      tokenOutAddr as `0x${string}`,
      amountInUnits,
      minOutUnits,
      check.context.session.agent_wallet_address as `0x${string}`,
    ],
  });

  const tx = await sendScopedTransaction({
    session: check.context.session,
    toolName: "execute_swap",
    targetContract: targetContract as `0x${string}`,
    data: calldata,
    usdAmount,
    slippageBps: params.maxSlippageBps,
  });

  return {
    ok: true as const,
    data: {
      chainId: INK_CHAIN_ID,
      status: tx.dryRun ? "simulated_submitted" : "submitted",
      dryRun: tx.dryRun,
      tokenIn: tokenInInfo.symbol,
      tokenOut: tokenOutInfo.symbol,
      amountIn: String(params.amountIn),
      expectedOut,
      notionalUsd: usdAmount.toFixed(2),
      remainingDailyUsd: check.context.remainingDailyUsd.toFixed(2),
      route: protocol === "xstocks" ? "xstocks-ink-router" : "ink-dex-aggregator",
      signerAddress: tx.signerAddress,
      txHash: tx.txHash,
    },
  };
}
