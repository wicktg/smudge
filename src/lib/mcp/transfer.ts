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
  isAddress,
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
  getNadoApiUrl,
  INK_CHAIN_ID,
  INK_EXPLORER_URL,
  isDryRun,
} from "./config";
import { decryptPrivateKey, sanitizeErrorMessage } from "./crypto";
import {
  checkNadoSubaccountExists,
  fetchLiveNadoCatalog,
  fetchLiveTokenPriceUsd,
} from "./nado";
import {
  getActiveDefaultSession,
  getSessionForWallet,
  getSupabaseClient,
  logAuditEvent,
  type ScopedSessionRecord,
} from "./supabase";
import { makeGuardrailError } from "./validator";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

function toDefaultSubaccountHex(address: string): `0x${string}` {
  const clean = address.toLowerCase().replace(/^0x/, "");
  return `0x${clean}64656661756c740000000000`;
}

function validateActiveSession(session: ScopedSessionRecord | null) {
  if (!session) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_WALLET_NOT_CONNECTED",
        "No active dedicated agent wallet connected. Connect one via agent_connect_wallet first."
      ),
    };
  }
  if (session.status !== "active") {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_SESSION_INACTIVE",
        `Agent wallet session is currently ${session.status}. Resume or reconnect before withdrawing or transferring.`
      ),
    };
  }
  if (Date.now() >= Date.parse(session.expires_at)) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_SESSION_EXPIRED",
        "Agent wallet session has expired. Reconnect a session via agent_connect_wallet."
      ),
    };
  }
  return { ok: true as const, session };
}

function convertX18FloorToTokenUnits(x18Value: bigint, tokenDecimals: number): bigint {
  if (tokenDecimals === 18) return x18Value;
  if (tokenDecimals < 18) {
    const scaleDown = BigInt(10) ** BigInt(18 - tokenDecimals);
    return x18Value / scaleDown;
  }
  const scaleUp = BigInt(10) ** BigInt(tokenDecimals - 18);
  return x18Value * scaleUp;
}

function convertTokenUnitsToX18(units: bigint, tokenDecimals: number): bigint {
  if (tokenDecimals === 18) return units;
  if (tokenDecimals < 18) {
    return units * (BigInt(10) ** BigInt(18 - tokenDecimals));
  }
  return units / (BigInt(10) ** BigInt(tokenDecimals - 18));
}

export async function withdrawFromNado(params: {
  asset: string;
  amount?: number;
  withdrawAll?: boolean;
  recipientAddress?: string;
  spotLeverage?: boolean;
  mainWallet?: string;
}) {
  if (!params.withdrawAll && (params.amount === undefined || !Number.isFinite(params.amount) || params.amount <= 0)) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INVALID_WITHDRAW_PARAMS",
        "Explicitly specify either a positive 'amount' or set 'withdrawAll: true'."
      ),
    };
  }

  if (params.recipientAddress) {
    if (!isAddress(params.recipientAddress) || params.recipientAddress.toLowerCase() === ZERO_ADDRESS) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "INVALID_ADDRESS",
          `Invalid recipientAddress: ${params.recipientAddress}`
        ),
      };
    }
  }

  if (!getSupabaseClient()) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
        "Supabase credentials are not configured on this deployment."
      ),
    };
  }

  const rawSession = params.mainWallet
    ? await getSessionForWallet(params.mainWallet)
    : await getActiveDefaultSession();

  const sessionCheck = validateActiveSession(rawSession);
  if (!sessionCheck.ok) return sessionCheck;
  const session = sessionCheck.session;

  const dryRun = isDryRun();
  const base = getNadoApiUrl();
  const spotLeverage = params.spotLeverage ?? false;

  const subStatus = await checkNadoSubaccountExists(session.agent_wallet_address);
  if (!subStatus.exists && (subStatus.known || !dryRun)) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_NADO_NO_SUBACCOUNT",
        "No Nado margin account found yet for this agent wallet.",
        { agentWalletAddress: session.agent_wallet_address }
      ),
    };
  }

  let productId = 0;
  let resolvedSymbol = params.asset.trim();
  let tokenAddress: Address | null = null;
  let withdrawFeeHuman = "0";
  let tokenDecimals = 6;

  try {
    const { symbols, productsById } = await fetchLiveNadoCatalog();
    const wantedUpper = resolvedSymbol.toUpperCase();
    const spotMatch =
      symbols.find((s) => s.type === "spot" && s.symbol.toUpperCase() === wantedUpper) ??
      symbols.find(
        (s) =>
          s.type === "spot" &&
          (s.symbol.toUpperCase().replace(/[^A-Z0-9]/g, "") ===
            wantedUpper.replace(/[^A-Z0-9]/g, ""))
      );

    if (!spotMatch) {
      const availableSpots = symbols
        .filter((s) => s.type === "spot")
        .map((s) => s.symbol)
        .join(", ");
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_UNKNOWN_SPOT_ASSET",
          `Spot asset "${params.asset}" not found on Nado. Available spot collateral assets: ${availableSpots}.`
        ),
      };
    }

    productId = spotMatch.product_id;
    resolvedSymbol = spotMatch.symbol;
    const prod = productsById.get(productId) as
      | { config?: { token?: string; withdraw_fee_x18?: string } }
      | undefined;

    if (prod?.config?.withdraw_fee_x18) {
      withdrawFeeHuman = Number(formatUnits(BigInt(prod.config.withdraw_fee_x18), 18)).toFixed(6);
    }

    const tokenAddr = prod?.config?.token;
    if (tokenAddr && isAddress(tokenAddr) && tokenAddr.toLowerCase() !== ZERO_ADDRESS) {
      tokenAddress = getAddress(tokenAddr);
      if (!dryRun) {
        const publicClient = getInkPublicClient();
        tokenDecimals = await publicClient.readContract({
          address: tokenAddress,
          abi: erc20Abi,
          functionName: "decimals",
        });
      } else {
        const known = findInkToken(resolvedSymbol);
        tokenDecimals = known?.decimals ?? (resolvedSymbol.toUpperCase() === "WETH" ? 18 : 6);
      }
    } else {
      const known = findInkToken(resolvedSymbol);
      tokenDecimals = known?.decimals ?? 18;
    }
  } catch (err) {
    if (!dryRun) throw err;
    const known = findInkToken(resolvedSymbol);
    tokenDecimals = known?.decimals ?? 6;
  }

  const sender = toDefaultSubaccountHex(session.agent_wallet_address);

  // Fetch current tx_nonce and max_withdrawable from Nado Gateway
  let txNonce = BigInt(0);
  let maxWithdrawableX18 = BigInt(0);

  if (dryRun) {
    try {
      const [noncesRes, maxRes] = await Promise.all([
        fetch(`${base}/query?type=nonces&address=${session.agent_wallet_address}`, {
          signal: AbortSignal.timeout(5000),
        }).then((r) => r.json() as Promise<{ data?: { tx_nonce?: string } }>),
        fetch(
          `${base}/query?type=max_withdrawable&product_id=${productId}&sender=${sender}&spot_leverage=${spotLeverage}`,
          { signal: AbortSignal.timeout(5000) }
        ).then((r) => r.json() as Promise<{ data?: { max_withdrawable?: string } }>),
      ]);
      txNonce = BigInt(noncesRes.data?.tx_nonce ?? "0");
      maxWithdrawableX18 = BigInt(maxRes.data?.max_withdrawable ?? "100000000000000000000");
    } catch {
      txNonce = BigInt(1);
      maxWithdrawableX18 = BigInt("100000000000000000000");
    }
  } else {
    const [noncesRes, maxRes] = await Promise.all([
      fetch(`${base}/query?type=nonces&address=${session.agent_wallet_address}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(6500),
      }),
      fetch(
        `${base}/query?type=max_withdrawable&product_id=${productId}&sender=${sender}&spot_leverage=${spotLeverage}`,
        { cache: "no-store", signal: AbortSignal.timeout(6500) }
      ),
    ]);
    if (!noncesRes.ok || !maxRes.ok) {
      throw new Error("Failed to query Nado tx_nonce or max_withdrawable.");
    }
    const noncesJson = (await noncesRes.json()) as {
      status?: string;
      data?: { tx_nonce?: string };
      error?: string;
    };
    const maxJson = (await maxRes.json()) as {
      status?: string;
      data?: { max_withdrawable?: string };
      error?: string;
    };
    if (noncesJson.data?.tx_nonce === undefined || maxJson.data?.max_withdrawable === undefined) {
      throw new Error(noncesJson.error || maxJson.error || "Invalid Nado query response.");
    }
    txNonce = BigInt(noncesJson.data.tx_nonce);
    maxWithdrawableX18 = BigInt(maxJson.data.max_withdrawable);
  }

  const maxHuman = formatUnits(maxWithdrawableX18, 18);
  let amountUnits: bigint;

  if (params.withdrawAll) {
    amountUnits = convertX18FloorToTokenUnits(maxWithdrawableX18, tokenDecimals);
    if (amountUnits <= BigInt(0)) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_ZERO_WITHDRAWABLE",
          `No withdrawable ${resolvedSymbol} balance on Nado (max_withdrawable: ${Number(maxHuman).toFixed(6)}, withdrawal fee: ${withdrawFeeHuman}).`,
          {
            symbol: resolvedSymbol,
            productId,
            maxWithdrawable: maxHuman,
            withdrawFee: withdrawFeeHuman,
          }
        ),
      };
    }
  } else {
    amountUnits = parseUnits(
      params.amount!.toFixed(Math.min(tokenDecimals, 12)),
      tokenDecimals
    );
    if (amountUnits <= BigInt(0)) {
      return {
        ok: false as const,
        error: makeGuardrailError("INVALID_WITHDRAW_AMOUNT", "Withdraw amount must be positive."),
      };
    }
    const requestedX18 = convertTokenUnitsToX18(amountUnits, tokenDecimals);
    if (requestedX18 > maxWithdrawableX18) {
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_NADO_EXCEEDS_MAX_WITHDRAWABLE",
          `Requested ${params.amount} ${resolvedSymbol} exceeds Nado's max withdrawable balance (${Number(maxHuman).toFixed(6)} ${resolvedSymbol}). Pass withdrawAll: true or lower the amount.`,
          {
            symbol: resolvedSymbol,
            requestedAmount: String(params.amount),
            maxWithdrawable: Number(maxHuman).toFixed(6),
            withdrawFee: withdrawFeeHuman,
          }
        ),
      };
    }
  }

  const humanWithdrawn = formatUnits(amountUnits, tokenDecimals);
  const destination = params.recipientAddress
    ? getAddress(params.recipientAddress)
    : getAddress(session.agent_wallet_address);
  const useV2 = destination.toLowerCase() !== session.agent_wallet_address.toLowerCase();

  let rawKey: Hex | null = decryptPrivateKey(session.encrypted_agent_private_key);
  const account = privateKeyToAccount(rawKey);
  rawKey = null;

  if (account.address.toLowerCase() !== session.agent_wallet_address.toLowerCase()) {
    throw new Error("Scoped key integrity check failed.");
  }

  const signature = useV2
    ? await account.signTypedData({
        domain: {
          name: "Nado",
          version: "0.0.1",
          chainId: BigInt(INK_CHAIN_ID),
          verifyingContract: APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        },
        types: {
          WithdrawCollateralV2: [
            { name: "sender", type: "bytes32" },
            { name: "productId", type: "uint32" },
            { name: "amount", type: "uint128" },
            { name: "nonce", type: "uint64" },
            { name: "sendTo", type: "address" },
            { name: "appendix", type: "uint128" },
          ],
        },
        primaryType: "WithdrawCollateralV2",
        message: {
          sender,
          productId,
          amount: amountUnits,
          nonce: txNonce,
          sendTo: destination,
          appendix: BigInt(0),
        },
      })
    : await account.signTypedData({
        domain: {
          name: "Nado",
          version: "0.0.1",
          chainId: BigInt(INK_CHAIN_ID),
          verifyingContract: APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        },
        types: {
          WithdrawCollateral: [
            { name: "sender", type: "bytes32" },
            { name: "productId", type: "uint32" },
            { name: "amount", type: "uint128" },
            { name: "nonce", type: "uint64" },
          ],
        },
        primaryType: "WithdrawCollateral",
        message: {
          sender,
          productId,
          amount: amountUnits,
          nonce: txNonce,
        },
      });

  const livePrice = (await fetchLiveTokenPriceUsd(resolvedSymbol)) ?? 1;
  const approxUsd = Number(humanWithdrawn) * livePrice;

  if (dryRun) {
    const syntheticHash = ("0x" +
      createHash("sha256")
        .update(`${session.id}:withdraw:${productId}:${txNonce.toString()}:${signature}`)
        .digest("hex")) as Hex;

    await logAuditEvent({
      sessionId: session.id,
      toolName: "nado_withdraw",
      targetContract: APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
      usdAmount: approxUsd,
      decision: "approved",
      txHash: syntheticHash,
    });

    return {
      ok: true as const,
      data: {
        chainId: INK_CHAIN_ID,
        venue: "Nado",
        method: useV2 ? "withdraw_collateral_v2" : "withdraw_collateral",
        status: "simulated_withdrawn",
        dryRun: true,
        symbol: resolvedSymbol,
        productId,
        tokenAddress,
        amount: humanWithdrawn,
        maxWithdrawableBefore: Number(maxHuman).toFixed(6),
        withdrawFee: withdrawFeeHuman,
        destinationAddress: destination,
        signerAddress: account.address,
        nonce: txNonce.toString(),
        referenceHash: syntheticHash,
      },
    };
  }

  const executePayload = useV2
    ? {
        withdraw_collateral_v2: {
          tx: {
            sender,
            productId,
            amount: amountUnits.toString(),
            nonce: txNonce.toString(),
            sendTo: destination.toLowerCase(),
            appendix: "0",
          },
          signature,
          spot_leverage: spotLeverage,
        },
      }
    : {
        withdraw_collateral: {
          tx: {
            sender,
            productId,
            amount: amountUnits.toString(),
            nonce: txNonce.toString(),
          },
          signature,
          spot_leverage: spotLeverage,
        },
      };

  const res = await fetch(`${base}/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(executePayload),
    cache: "no-store",
    signal: AbortSignal.timeout(8500),
  });
  const rawText = await res.text();
  let parsed: { status?: string; error?: string; error_code?: number } = {};
  try {
    parsed = JSON.parse(rawText) as typeof parsed;
  } catch {
    parsed = {};
  }

  if (!res.ok || parsed.status !== "success") {
    const errMsg = sanitizeErrorMessage(
      parsed.error || rawText || `Nado Gateway HTTP ${res.status}`
    );
    await logAuditEvent({
      sessionId: session.id,
      toolName: "nado_withdraw",
      targetContract: APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
      usdAmount: approxUsd,
      decision: "failed",
      blockReason: errMsg,
    });
    return {
      ok: false as const,
      error: makeGuardrailError("NADO_WITHDRAW_ERROR", errMsg, {
        symbol: resolvedSymbol,
        productId,
        ...(parsed.error_code !== undefined ? { nadoErrorCode: parsed.error_code } : {}),
      }),
    };
  }

  await logAuditEvent({
    sessionId: session.id,
    toolName: "nado_withdraw",
    targetContract: APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
    usdAmount: approxUsd,
    decision: "approved",
  });

  return {
    ok: true as const,
    data: {
      chainId: INK_CHAIN_ID,
      venue: "Nado",
      method: useV2 ? "withdraw_collateral_v2" : "withdraw_collateral",
      status: "submitted_onchain_settlement",
      dryRun: false,
      symbol: resolvedSymbol,
      productId,
      tokenAddress,
      amount: humanWithdrawn,
      maxWithdrawableBefore: Number(maxHuman).toFixed(6),
      withdrawFee: withdrawFeeHuman,
      destinationAddress: destination,
      signerAddress: account.address,
      nonce: txNonce.toString(),
      note: "Nado withdrawal queued for on-chain settlement on Ink Chain (57073). Check ink_get_balances shortly.",
    },
  };
}

export async function transferOnInkEvm(params: {
  asset: string;
  toAddress: string;
  amount?: number;
  sendAll?: boolean;
  mainWallet?: string;
}) {
  if (!isAddress(params.toAddress) || params.toAddress.toLowerCase() === ZERO_ADDRESS) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INVALID_ADDRESS",
        `Invalid destination EVM address: ${params.toAddress}`
      ),
    };
  }

  if (!params.sendAll && (params.amount === undefined || !Number.isFinite(params.amount) || params.amount <= 0)) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INVALID_TRANSFER_PARAMS",
        "Explicitly specify either a positive 'amount' or set 'sendAll: true'."
      ),
    };
  }

  if (!getSupabaseClient()) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
        "Supabase credentials are not configured on this deployment."
      ),
    };
  }

  const rawSession = params.mainWallet
    ? await getSessionForWallet(params.mainWallet)
    : await getActiveDefaultSession();

  const sessionCheck = validateActiveSession(rawSession);
  if (!sessionCheck.ok) return sessionCheck;
  const session = sessionCheck.session;

  const destination = getAddress(params.toAddress);
  const dryRun = isDryRun();
  const assetClean = params.asset.trim();
  const knownToken = findInkToken(assetClean);

  let isNativeEth = assetClean.toUpperCase() === "ETH";
  let tokenAddress: Address | null = null;
  let symbol = assetClean.toUpperCase();
  let decimals = 18;

  if (!isNativeEth) {
    if (knownToken && knownToken.address !== "native") {
      tokenAddress = knownToken.address;
      symbol = knownToken.symbol;
      decimals = knownToken.decimals;
    } else if (isAddress(assetClean)) {
      tokenAddress = getAddress(assetClean);
      if (!dryRun) {
        const publicClient = getInkPublicClient();
        const [onchainDec, onchainSym] = await Promise.all([
          publicClient.readContract({
            address: tokenAddress,
            abi: erc20Abi,
            functionName: "decimals",
          }),
          publicClient
            .readContract({
              address: tokenAddress,
              abi: erc20Abi,
              functionName: "symbol",
            })
            .catch(() => "ERC20"),
        ]);
        decimals = Number(onchainDec);
        symbol = onchainSym;
      } else {
        decimals = 18;
      }
    } else {
      isNativeEth = false;
      return {
        ok: false as const,
        error: makeGuardrailError(
          "GUARDRAIL_UNSUPPORTED_TOKEN",
          `Unknown asset "${params.asset}". Pass "ETH", a supported symbol (USDT0, USDC, USDG, WETH, KBTC, wSPYx), or an Ink Chain ERC-20 contract address.`
        ),
      };
    }
  }

  let rawKey: Hex | null = decryptPrivateKey(session.encrypted_agent_private_key);
  const account = privateKeyToAccount(rawKey);
  rawKey = null;

  if (account.address.toLowerCase() !== session.agent_wallet_address.toLowerCase()) {
    throw new Error("Scoped key integrity check failed.");
  }

  if (dryRun) {
    const humanAmount = params.sendAll ? "1.0" : String(params.amount);
    const syntheticHash = ("0x" +
      createHash("sha256")
        .update(`${session.id}:transfer:${symbol}:${destination}:${humanAmount}:${Date.now()}`)
        .digest("hex")) as Hex;

    await logAuditEvent({
      sessionId: session.id,
      toolName: "evm_transfer",
      targetContract: tokenAddress ?? destination,
      usdAmount: Number(humanAmount),
      decision: "approved",
      txHash: syntheticHash,
    });

    return {
      ok: true as const,
      data: {
        chainId: INK_CHAIN_ID,
        status: "simulated_transferred",
        dryRun: true,
        asset: symbol,
        tokenAddress: tokenAddress ?? "native",
        fromAddress: account.address,
        toAddress: destination,
        amount: humanAmount,
        txHash: syntheticHash,
        explorerUrl: `${INK_EXPLORER_URL}/tx/${syntheticHash}`,
      },
    };
  }

  const publicClient = getInkPublicClient();
  const primaryRpc = getInkRpcUrl();
  const fallbackRpc =
    process.env.INK_FALLBACK_RPC_URL?.trim() || "https://ink-rpc.publicnode.com";
  const walletClient = createWalletClient({
    account,
    chain: ink,
    transport: fallback([http(primaryRpc), http(fallbackRpc)]),
  });

  if (isNativeEth) {
    const balanceWei = await publicClient.getBalance({ address: account.address });
    let sendWei: bigint;

    if (params.sendAll) {
      const gasPrice = await publicClient.getGasPrice();
      const gasLimit = await publicClient
        .estimateGas({ account: account.address, to: destination, value: BigInt(1) })
        .catch(() => BigInt(21_000));
      // Reserve execution gas * 3 + small L1 data fee safety buffer on OP Stack Ink
      const gasReserve = gasLimit * gasPrice * BigInt(3) + parseUnits("0.00001", 18);
      if (balanceWei <= gasReserve) {
        return {
          ok: false as const,
          error: makeGuardrailError(
            "INSUFFICIENT_ETH_FOR_SWEEP",
            `Native ETH balance (${formatEther(balanceWei)} ETH) is too low to cover Ink Chain gas reserve (${formatEther(gasReserve)} ETH).`,
            { balanceEth: formatEther(balanceWei), gasReserveEth: formatEther(gasReserve) }
          ),
        };
      }
      sendWei = balanceWei - gasReserve;
    } else {
      sendWei = parseUnits(params.amount!.toFixed(18), 18);
      if (sendWei > balanceWei) {
        return {
          ok: false as const,
          error: makeGuardrailError(
            "INSUFFICIENT_BALANCE",
            `Insufficient ETH balance. Available: ${formatEther(balanceWei)} ETH, requested: ${params.amount} ETH.`,
            { availableEth: formatEther(balanceWei) }
          ),
        };
      }
    }

    const ethPrice = (await fetchLiveTokenPriceUsd("ETH")) ?? 1600;
    const usdAmount = Number(formatEther(sendWei)) * ethPrice;

    try {
      await publicClient.call({
        account: account.address,
        to: destination,
        value: sendWei,
      });

      const txHash = await walletClient.sendTransaction({
        to: destination,
        value: sendWei,
      });

      await logAuditEvent({
        sessionId: session.id,
        toolName: "evm_transfer",
        targetContract: destination,
        usdAmount,
        decision: "approved",
        txHash,
      });

      return {
        ok: true as const,
        data: {
          chainId: INK_CHAIN_ID,
          status: "submitted",
          dryRun: false,
          asset: "ETH",
          tokenAddress: "native",
          fromAddress: account.address,
          toAddress: destination,
          amount: formatEther(sendWei),
          txHash,
          explorerUrl: `${INK_EXPLORER_URL}/tx/${txHash}`,
        },
      };
    } catch (err) {
      const cleanMsg = sanitizeErrorMessage(err);
      await logAuditEvent({
        sessionId: session.id,
        toolName: "evm_transfer",
        targetContract: destination,
        usdAmount,
        decision: "failed",
        blockReason: cleanMsg,
      });
      return {
        ok: false as const,
        error: makeGuardrailError("EVM_TRANSFER_ERROR", cleanMsg),
      };
    }
  }

  // ERC-20 transfer
  if (!tokenAddress) {
    return {
      ok: false as const,
      error: makeGuardrailError("INVALID_TOKEN", "Missing ERC-20 contract address."),
    };
  }

  const [tokenBal, ethGasBal] = await Promise.all([
    publicClient.readContract({
      address: tokenAddress,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [account.address],
    }),
    publicClient.getBalance({ address: account.address }),
  ]);

  if (ethGasBal === BigInt(0)) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INSUFFICIENT_GAS_ETH",
        `Burner wallet ${account.address} has 0 ETH on Ink Chain to pay gas for ERC-20 transfer.`
      ),
    };
  }

  const sendUnits = params.sendAll
    ? tokenBal
    : parseUnits(params.amount!.toFixed(Math.min(decimals, 12)), decimals);

  if (sendUnits <= BigInt(0)) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INSUFFICIENT_BALANCE",
        `Zero ${symbol} balance available in ${account.address}.`
      ),
    };
  }

  if (sendUnits > tokenBal) {
    return {
      ok: false as const,
      error: makeGuardrailError(
        "INSUFFICIENT_BALANCE",
        `Insufficient ${symbol} balance. Available: ${formatUnits(tokenBal, decimals)}, requested: ${params.amount}.`,
        { available: formatUnits(tokenBal, decimals), symbol }
      ),
    };
  }

  const calldata = encodeFunctionData({
    abi: erc20Abi,
    functionName: "transfer",
    args: [destination, sendUnits],
  });

  const tokenPrice = (await fetchLiveTokenPriceUsd(symbol)) ?? 1;
  const usdAmount = Number(formatUnits(sendUnits, decimals)) * tokenPrice;

  try {
    await publicClient.call({
      account: account.address,
      to: tokenAddress,
      data: calldata,
    });

    const txHash = await walletClient.sendTransaction({
      to: tokenAddress,
      data: calldata,
    });

    await logAuditEvent({
      sessionId: session.id,
      toolName: "evm_transfer",
      targetContract: tokenAddress,
      usdAmount,
      decision: "approved",
      txHash,
    });

    return {
      ok: true as const,
      data: {
        chainId: INK_CHAIN_ID,
        status: "submitted",
        dryRun: false,
        asset: symbol,
        tokenAddress,
        fromAddress: account.address,
        toAddress: destination,
        amount: formatUnits(sendUnits, decimals),
        txHash,
        explorerUrl: `${INK_EXPLORER_URL}/tx/${txHash}`,
      },
    };
  } catch (err) {
    const cleanMsg = sanitizeErrorMessage(err);
    await logAuditEvent({
      sessionId: session.id,
      toolName: "evm_transfer",
      targetContract: tokenAddress,
      usdAmount,
      decision: "failed",
      blockReason: cleanMsg,
    });
    return {
      ok: false as const,
      error: makeGuardrailError("EVM_TRANSFER_ERROR", cleanMsg),
    };
  }
}
