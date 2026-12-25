import { erc20Abi, formatEther, formatUnits, type Address, type Hex } from "viem";
import { getEnv } from "../config/env.js";
import { getInkPublicClient, INK_CHAIN_ID, INK_EXPLORER_URL, INK_TOKENS } from "../config/ink.js";
import { fetchLiveTokenPriceUsd } from "./nado.js";

export async function fetchInkWalletBalances(walletAddress: Address) {
  const client = getInkPublicClient();
  const env = getEnv();

  const tokenEntries = Object.values(INK_TOKENS).filter((t) => t.address !== "native");

  // Resolve live prices from Nado Oracle in parallel with on-chain RPC reads
  const [ethPriceLive, ...tokenPricesLive] = await Promise.all([
    fetchLiveTokenPriceUsd("ETH"),
    ...tokenEntries.map((t) => fetchLiveTokenPriceUsd(t.symbol)),
  ]);
  const ethUsdPrice = ethPriceLive ?? INK_TOKENS.ETH.approxUsdPrice;

  try {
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
      const raw = res?.status === "success" ? (res.result as bigint) : 0n;
      const formatted = formatUnits(raw, token.decimals);
      const priceUsd = tokenPricesLive[idx] ?? token.approxUsdPrice;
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
  } catch {
    if (!env.DRY_RUN) {
      throw new Error(`Failed to fetch Ink Chain (${INK_CHAIN_ID}) balances for ${walletAddress}`);
    }
    return {
      chainId: INK_CHAIN_ID,
      address: walletAddress,
      source: "ink-rpc-unreachable",
      balances: [
        {
          symbol: "ETH",
          address: "native",
          amount: "0.000000",
          oraclePriceUsd: ethUsdPrice.toFixed(2),
          usdValue: "0.00",
        },
      ],
    };
  }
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
      status: getEnv().DRY_RUN ? "simulated_confirmed" : "pending_or_not_found",
      explorerUrl,
    };
  }
}
