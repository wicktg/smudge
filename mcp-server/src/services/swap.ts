import {
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  fallback,
  formatUnits,
  getAddress,
  http,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ink } from "viem/chains";
import { getEnv } from "../config/env.js";
import {
  APPROVED_INK_CONTRACTS,
  findInkToken,
  getInkPublicClient,
  INK_CHAIN_ID,
  INK_TOKENS,
} from "../config/ink.js";
import { getGuardrailStore } from "../db/guardrails.js";
import { decryptPrivateKey } from "../security/crypto.js";
import { makeGuardrailError, sanitizeErrorMessage } from "../security/errors.js";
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

  const env = getEnv();
  const amountInUnits = parseUnits(String(params.amountIn), tokenInInfo.decimals);
  let swapData: Hex;
  let valueWei = BigInt(0);
  let resolvedOut = expectedOut;

  if (env.DRY_RUN) {
    const tokenInAddr =
      tokenInInfo.address === "native" ? INK_TOKENS.WETH.address : tokenInInfo.address;
    const tokenOutAddr =
      tokenOutInfo.address === "native" ? INK_TOKENS.WETH.address : tokenOutInfo.address;
    const minOutFloat = Number(expectedOut) * (1 - params.maxSlippageBps / 10_000);
    const minOutUnits = parseUnits(minOutFloat.toFixed(Math.min(tokenOutInfo.decimals, 6)), tokenOutInfo.decimals);

    swapData = encodeFunctionData({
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
  } else {
    const kyberNative = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
    const kyberTokenIn =
      tokenInInfo.address === "native" ? kyberNative : tokenInInfo.address;
    const kyberTokenOut =
      tokenOutInfo.address === "native" ? kyberNative : tokenOutInfo.address;

    try {
      const routeRes = await fetch(
        `https://aggregator-api.kyberswap.com/ink/api/v1/routes?tokenIn=${kyberTokenIn}&tokenOut=${kyberTokenOut}&amountIn=${amountInUnits.toString()}`,
        {
          headers: { "x-client-id": "smudge-mcp" },
          signal: AbortSignal.timeout(8000),
        }
      );
      const routeJson = (await routeRes.json()) as {
        code?: number;
        message?: string;
        data?: { routeSummary?: Record<string, unknown>; routerAddress?: string };
      };
      if (!routeRes.ok || !routeJson.data?.routeSummary || !routeJson.data?.routerAddress) {
        throw new Error(routeJson.message || `KyberSwap route lookup failed (HTTP ${routeRes.status})`);
      }

      const routerAddr = getAddress(routeJson.data.routerAddress);
      if (routerAddr.toLowerCase() !== targetContract.toLowerCase()) {
        throw new Error(`Aggregator router ${routerAddr} does not match approved router ${targetContract}.`);
      }

      const agentAddr = check.context.session.agent_wallet_address as Address;

      if (tokenInInfo.address !== "native") {
        const publicClient = getInkPublicClient();
        const currentAllowance = await publicClient.readContract({
          address: tokenInInfo.address,
          abi: erc20Abi,
          functionName: "allowance",
          args: [agentAddr, routerAddr],
        });
        if (currentAllowance < amountInUnits) {
          let rawKey: Hex | null = decryptPrivateKey(
            check.context.session.encrypted_agent_private_key
          );
          const account = privateKeyToAccount(rawKey);
          rawKey = null;

          const walletClient = createWalletClient({
            account,
            chain: ink,
            transport: fallback([http(env.INK_RPC_URL), http(env.INK_FALLBACK_RPC_URL)]),
          });
          const approveHash = await walletClient.writeContract({
            address: tokenInInfo.address,
            abi: erc20Abi,
            functionName: "approve",
            args: [routerAddr, amountInUnits],
          });
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
      }

      const buildRes = await fetch(
        "https://aggregator-api.kyberswap.com/ink/api/v1/route/build",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-client-id": "smudge-mcp",
          },
          body: JSON.stringify({
            routeSummary: routeJson.data.routeSummary,
            sender: agentAddr,
            recipient: agentAddr,
            slippageTolerance: params.maxSlippageBps,
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      const buildJson = (await buildRes.json()) as {
        code?: number;
        message?: string;
        data?: { data?: string; amountOut?: string; transactionValue?: string };
      };
      if (!buildRes.ok || !buildJson.data?.data) {
        throw new Error(buildJson.message || `KyberSwap route build failed (HTTP ${buildRes.status})`);
      }

      swapData = buildJson.data.data as Hex;
      valueWei = BigInt(buildJson.data.transactionValue || "0");
      if (buildJson.data.amountOut) {
        resolvedOut = Number(
          formatUnits(BigInt(buildJson.data.amountOut), tokenOutInfo.decimals)
        ).toFixed(6);
      }
    } catch (err) {
      await getGuardrailStore().refundSpend(check.context.session.id, usdAmount);
      return {
        ok: false as const,
        error: makeGuardrailError("SWAP_ROUTE_ERROR", sanitizeErrorMessage(err), {
          tokenIn: tokenInInfo.symbol,
          tokenOut: tokenOutInfo.symbol,
        }),
      };
    }
  }

  const tx = await sendScopedTransaction({
    session: check.context.session,
    toolName: "execute_swap",
    targetContract: targetContract as `0x${string}`,
    data: swapData,
    valueWei,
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
      expectedOut: resolvedOut,
      notionalUsd: usdAmount.toFixed(2),
      remainingDailyUsd: check.context.remainingDailyUsd.toFixed(2),
      route: env.DRY_RUN ? "ink-dex-aggregator (dry-run)" : "kyberswap-ink-v2",
      signerAddress: tx.signerAddress,
      txHash: tx.txHash,
    },
  };
}
