import { createHash } from "node:crypto";
import {
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  fallback,
  formatEther,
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
import {
  APPROVED_INK_CONTRACTS,
  findInkToken,
  getInkPublicClient,
  getInkRpcUrl,
  INK_CHAIN_ID,
  INK_EXPLORER_URL,
  INK_TOKENS,
  isDryRun,
} from "./config";
import { decryptPrivateKey, sanitizeErrorMessage } from "./crypto";
import { fetchLiveTokenPriceUsd } from "./nado";
import { logAuditEvent, refundDailySpend, type ScopedSessionRecord } from "./supabase";
import { makeGuardrailError, validateAndReserveExecution } from "./validator";

const ROUTER_SWAP_ABI = parseAbi([
  "function swapExactTokensForTokens(address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMin, address recipient) external returns (uint256)",
]);

export async function fetchInkWalletBalances(walletAddress: Address) {
  const client = getInkPublicClient();
  const tokenEntries = Object.values(INK_TOKENS).filter((t) => t.address !== "native");

  const [ethPriceLive, ...tokenPricesLive] = await Promise.all([
    fetchLiveTokenPriceUsd("ETH"),
    ...tokenEntries.map((t) => fetchLiveTokenPriceUsd(t.symbol)),
  ]);
  const ethUsdPrice = ethPriceLive ?? INK_TOKENS.ETH.fallbackUsdPrice;

  const ethWei = await client.getBalance({ address: walletAddress });
  const ethAmount = formatEther(ethWei);

  const contracts = tokenEntries.map((t) => ({
    address: t.address as Address,
    abi: erc20Abi,
    functionName: "balanceOf" as const,
    args: [walletAddress] as const,
  }));

  const calls = await client.multicall({ contracts, allowFailure: true });

  const balances = [
    {
      symbol: "ETH",
      address: "native",
      amount: Number(ethAmount).toFixed(6),
      oraclePriceUsd: ethUsdPrice.toFixed(2),
      usdValue: (Number(ethAmount) * ethUsdPrice).toFixed(2),
    },
  ];

  tokenEntries.forEach((token, idx) => {
    const res = calls[idx];
    const raw = res?.status === "success" ? (res.result as bigint) : BigInt(0);
    const formatted = formatUnits(raw, token.decimals);
    const priceUsd = tokenPricesLive[idx] ?? token.fallbackUsdPrice;
    balances.push({
      symbol: token.symbol,
      address: token.address as string,
      amount: Number(formatted).toFixed(4),
      oraclePriceUsd: priceUsd.toFixed(2),
      usdValue: (Number(formatted) * priceUsd).toFixed(2),
    });
  });

  return {
    chainId: INK_CHAIN_ID,
    address: walletAddress,
    source: "ink-rpc",
    balances,
  };
}

export async function fetchInkTxStatus(txHash: Hex) {
  const client = getInkPublicClient();
  const explorerUrl = `${INK_EXPLORER_URL}/tx/${txHash}`;

  try {
    const receipt = await client.getTransactionReceipt({ hash: txHash });
    const gasCostWei = receipt.gasUsed * receipt.effectiveGasPrice;
    return {
      chainId: INK_CHAIN_ID,
      txHash,
      status: receipt.status === "success" ? "confirmed" : "reverted",
      blockNumber: Number(receipt.blockNumber),
      gasUsed: receipt.gasUsed.toString(),
      gasUsedEth: formatEther(gasCostWei),
      explorerUrl,
    };
  } catch {
    return {
      chainId: INK_CHAIN_ID,
      txHash,
      status: isDryRun() ? "simulated_confirmed" : "pending_or_not_found",
      explorerUrl,
    };
  }
}

export async function sendScopedTransaction(params: {
  session: ScopedSessionRecord;
  toolName: string;
  targetContract: Address;
  data: Hex;
  valueWei?: bigint;
  usdAmount: number;
  slippageBps: number | null;
}) {
  let decryptedKey: Hex | null = decryptPrivateKey(params.session.encrypted_agent_private_key);
  const account = privateKeyToAccount(decryptedKey);
  decryptedKey = null;

  if (account.address.toLowerCase() !== params.session.agent_wallet_address.toLowerCase()) {
    await refundDailySpend(params.session.id, params.usdAmount);
    throw new Error("Scoped key integrity check failed.");
  }

  if (isDryRun()) {
    const syntheticHash = ("0x" +
      createHash("sha256")
        .update(`${params.session.id}:${params.targetContract}:${params.data}:${Date.now()}`)
        .digest("hex")) as Hex;

    await logAuditEvent({
      sessionId: params.session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "approved",
      txHash: syntheticHash,
    });

    return { dryRun: true, txHash: syntheticHash, signerAddress: account.address };
  }

  try {
    const publicClient = getInkPublicClient();
    await publicClient.call({
      account: account.address,
      to: params.targetContract,
      data: params.data,
      value: params.valueWei ?? BigInt(0),
    });

    const walletClient = createWalletClient({
      account,
      chain: ink,
      transport: http(getInkRpcUrl()),
    });

    const txHash = await walletClient.sendTransaction({
      to: params.targetContract,
      data: params.data,
      value: params.valueWei ?? BigInt(0),
    });

    await logAuditEvent({
      sessionId: params.session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "approved",
      txHash,
    });

    return { dryRun: false, txHash, signerAddress: account.address };
  } catch (err) {
    await refundDailySpend(params.session.id, params.usdAmount);
    const cleanMsg = sanitizeErrorMessage(err);
    await logAuditEvent({
      sessionId: params.session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "failed",
      blockReason: cleanMsg,
    });
    throw new Error(`Execution failed before broadcast: ${cleanMsg}`);
  }
}

export async function executeInkSwap(params: {
  mainWallet?: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: number;
  maxSlippageBps: number;
  targetContract?: string;
  baseUrl?: string;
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

  const tokenInUsd = liveInPrice ?? tokenInInfo.fallbackUsdPrice;
  const tokenOutUsd = liveOutPrice ?? tokenOutInfo.fallbackUsdPrice;

  const usdAmount = Number((params.amountIn * tokenInUsd).toFixed(6));
  const expectedOut = (usdAmount / tokenOutUsd).toFixed(6);
  const protocol = params.tokenOut.toUpperCase().includes("X") ? "xstocks" : "dex";
  const targetContract =
    params.targetContract ??
    (protocol === "xstocks"
      ? APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER
      : APPROVED_INK_CONTRACTS.DEX_ROUTER);

  const check = await validateAndReserveExecution({
    toolName: "execute_swap",
    mainWallet: params.mainWallet,
    targetContract,
    protocol,
    usdAmount,
    slippageBps: params.maxSlippageBps,
    baseUrl: params.baseUrl,
  });

  if (!check.ok) {
    if (
      check.error.code === "GUARDRAIL_CONTRACT_NOT_ALLOWED" &&
      !params.targetContract
    ) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          check.error.code,
          `${check.error.message} Run agent_update_limits with action="update" and allowedProtocols=["nado","xstocks","dex"] to refresh your session to the latest verified Ink router (${targetContract}).`,
          check.error.details
        ),
      };
    }
    return { ok: false as const, error: check.error };
  }

  const amountInUnits = parseUnits(String(params.amountIn), tokenInInfo.decimals);
  let swapData: Hex;
  let valueWei = BigInt(0);
  let resolvedOut = expectedOut;

  if (isDryRun()) {
    const tokenInAddr =
      tokenInInfo.address === "native" ? INK_TOKENS.WETH.address : tokenInInfo.address;
    const tokenOutAddr =
      tokenOutInfo.address === "native" ? INK_TOKENS.WETH.address : tokenOutInfo.address;
    const minOutFloat = Number(expectedOut) * (1 - params.maxSlippageBps / 10_000);
    const minOutUnits = parseUnits(
      minOutFloat.toFixed(Math.min(tokenOutInfo.decimals, 6)),
      tokenOutInfo.decimals
    );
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
          cache: "no-store",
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

      // Ensure ERC-20 allowance before building/simulating KyberSwap calldata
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

          const primaryRpc = getInkRpcUrl();
          const fallbackRpc =
            process.env.INK_FALLBACK_RPC_URL?.trim() || "https://ink-rpc.publicnode.com";
          const walletClient = createWalletClient({
            account,
            chain: ink,
            transport: fallback([http(primaryRpc), http(fallbackRpc)]),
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
          cache: "no-store",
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
      await refundDailySpend(check.context.session.id, usdAmount);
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
      route: isDryRun() ? "ink-dex-aggregator (dry-run)" : "kyberswap-ink-v2",
      signerAddress: tx.signerAddress,
      txHash: tx.txHash,
    },
  };
}
