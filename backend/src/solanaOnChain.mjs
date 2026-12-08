/**
 * Real Solana Mainnet SPL Mint Authority Byte Decoder + Devnet SPL Memo v2 Research Timestamp.
 * Zero external Solana npm dependencies — pure Node 22 Buffer & Base58 wire encoding.
 * AlphaRail Studio — SurviveSol
 */

export const MAINNET_RPC_URL = process.env.SOLANA_MAINNET_RPC || "https://api.mainnet-beta.solana.com";
export const DEVNET_RPC_URL = process.env.SOLANA_DEVNET_RPC || "https://api.devnet.solana.com";

export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const MEMO_V2_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map([...BASE58_ALPHABET].map((ch, idx) => [ch, idx]));

export class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = "BadRequestError";
    this.statusCode = 400;
  }
}

/**
 * Decode a Base58 string to Uint8Array. Throws on invalid Base58 characters.
 */
export function decodeBase58(input) {
  if (typeof input !== "string" || input.length === 0) {
    throw new Error("Base58 string must be non-empty");
  }
  const bytes = [0];
  for (let i = 0; i < input.length; i += 1) {
    const val = BASE58_MAP.get(input[i]);
    if (val === undefined) {
      throw new Error(`Invalid Base58 character at index ${i}`);
    }
    let carry = val;
    for (let j = 0; j < bytes.length; j += 1) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  while (leadingZeros < input.length && input[leadingZeros] === "1") {
    leadingZeros += 1;
  }
  if (leadingZeros === input.length) {
    return new Uint8Array(leadingZeros);
  }
  const reversed = bytes.reverse();
  const result = new Uint8Array(leadingZeros + reversed.length);
  result.set(reversed, leadingZeros);
  return result;
}

/**
 * Encode a Uint8Array / Buffer into Base58 string.
 */
export function encodeBase58(bytes) {
  if (!bytes || bytes.length === 0) return "";
  const digits = [0];
  for (let i = 0; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1;
  }
  let out = "1".repeat(leadingZeros);
  if (leadingZeros < bytes.length) {
    for (let i = digits.length - 1; i >= 0; i -= 1) {
      out += BASE58_ALPHABET[digits[i]];
    }
  }
  return out;
}

/**
 * Validate a 32-byte Solana Base58 public key.
 */
export function validateSolanaPubkey(pubkey) {
  if (typeof pubkey !== "string" || pubkey.length < 32 || pubkey.length > 44) {
    return false;
  }
  try {
    return decodeBase58(pubkey).length === 32;
  } catch {
    return false;
  }
}

export function encodeCompactU16(len) {
  const out = [];
  let rem = len;
  while (true) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    elem |= 0x80;
    out.push(elem);
  }
  return Uint8Array.from(out);
}

export function decodeCompactU16(buf, offset = 0) {
  let val = 0;
  let shift = 0;
  let bytesRead = 0;
  while (true) {
    const byte = buf[offset + bytesRead];
    if (byte === undefined) throw new Error("Unexpected EOF reading compact-u16");
    val |= (byte & 0x7f) << shift;
    bytesRead += 1;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value: val, bytesRead };
}

/**
 * Decode SPL Token / Token-2022 Mint account layout (>= 82 bytes):
 *   offset  0..4  : mintAuthorityOption (COption<Pubkey>, 0 = revoked, 1 = active)
 *   offset  4..36 : mintAuthority Pubkey (32 bytes)
 *   offset 36..44 : supply (u64 LE)
 *   offset 44     : decimals (u8)
 *   offset 45     : isInitialized (bool u8)
 *   offset 46..50 : freezeAuthorityOption (COption<Pubkey>, 0 = revoked, 1 = active)
 *   offset 50..82 : freezeAuthority Pubkey (32 bytes)
 */
export function decodeSplMintAccount(dataBase64OrBuffer, owner = SPL_TOKEN_PROGRAM_ID) {
  const buf = Buffer.isBuffer(dataBase64OrBuffer)
    ? dataBase64OrBuffer
    : Buffer.from(dataBase64OrBuffer, "base64");

  if (buf.length < 82) {
    throw new Error(`Invalid SPL Mint account byte length: ${buf.length} (expected >= 82)`);
  }

  const mintAuthorityOption = buf.readUInt32LE(0);
  const mintAuthorityActive = mintAuthorityOption !== 0;
  const mintAuthorityRevoked = mintAuthorityOption === 0;
  const mintAuthorityPubkey = mintAuthorityActive ? encodeBase58(buf.subarray(4, 36)) : null;

  const supplyRaw = buf.readBigUInt64LE(36).toString();
  const decimals = buf.readUInt8(44);
  const isInitialized = buf.readUInt8(45) === 1;

  const freezeAuthorityOption = buf.readUInt32LE(46);
  const freezeAuthorityActive = freezeAuthorityOption !== 0;
  const freezeAuthorityRevoked = freezeAuthorityOption === 0;
  const freezeAuthorityPubkey = freezeAuthorityActive ? encodeBase58(buf.subarray(50, 82)) : null;

  let tokenProgram = "Other";
  if (owner === SPL_TOKEN_PROGRAM_ID) tokenProgram = "SPL Token";
  else if (owner === TOKEN_2022_PROGRAM_ID) tokenProgram = "Token-2022";

  return {
    tokenProgram,
    owner,
    mintAuthorityOption,
    mintAuthorityActive,
    mintAuthorityRevoked,
    mintAuthorityPubkey,
    freezeAuthorityOption,
    freezeAuthorityActive,
    freezeAuthorityRevoked,
    freezeAuthorityPubkey,
    supplyRaw,
    decimals,
    isInitialized,
    dataLength: buf.length,
  };
}

/**
 * Create a stateful Solana Mainnet SPL Mint auditor with 10-min in-memory cache.
 */
export function createSolanaAuditor({
  mainnetRpcUrl = MAINNET_RPC_URL,
  devnetRpcUrl = DEVNET_RPC_URL,
  fetchFn = globalThis.fetch,
  mintCacheTtlMs = 600_000,
  batchSize = 50,
  rpcTimeoutMs = 6000,
} = {}) {
  const mintCache = new Map(); // mint -> { expiresAtMs, data }

  async function rpcCall(url, method, params) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), rpcTimeoutMs);
    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Solana RPC HTTP ${res.status}`);
      }
      const json = await res.json();
      if (json.error) {
        throw new Error(`Solana RPC error: ${json.error.message || JSON.stringify(json.error)}`);
      }
      return json.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async function auditMintsOnChain(mintAddresses) {
    const now = Date.now();
    const uniqueValid = [];
    const seen = new Set();

    for (const m of mintAddresses || []) {
      if (typeof m === "string" && !seen.has(m) && validateSolanaPubkey(m)) {
        seen.add(m);
        uniqueValid.push(m);
      }
    }

    const resultsByMint = {};
    const toFetch = [];

    for (const mint of uniqueValid) {
      const cached = mintCache.get(mint);
      if (cached && cached.expiresAtMs > now) {
        resultsByMint[mint] = cached.data;
      } else {
        toFetch.push(mint);
      }
    }

    let slot = null;
    let batchesOk = 0;
    let batchesFailed = 0;

    for (let i = 0; i < toFetch.length; i += batchSize) {
      const chunk = toFetch.slice(i, i + batchSize);
      try {
        const result = await rpcCall(mainnetRpcUrl, "getMultipleAccounts", [
          chunk,
          { encoding: "base64" },
        ]);
        if (result?.context?.slot) {
          slot = result.context.slot;
        }
        const accounts = result?.value || [];
        batchesOk += 1;

        for (let j = 0; j < chunk.length; j += 1) {
          const mint = chunk[j];
          const acc = accounts[j];
          if (!acc || !Array.isArray(acc.data) || typeof acc.data[0] !== "string") continue;
          try {
            const decoded = decodeSplMintAccount(acc.data[0], acc.owner);
            resultsByMint[mint] = decoded;
            mintCache.set(mint, { expiresAtMs: Date.now() + mintCacheTtlMs, data: decoded });
          } catch {
            // Skip non-mint accounts cleanly
          }
        }
      } catch {
        batchesFailed += 1;
      }
    }

    return {
      resultsByMint,
      requestedCount: uniqueValid.length,
      auditedCount: Object.keys(resultsByMint).length,
      slot,
      batchesOk,
      batchesFailed,
      rpcUrl: mainnetRpcUrl,
    };
  }

  async function probeMainnetSlot() {
    const slot = await rpcCall(mainnetRpcUrl, "getSlot", [{ commitment: "confirmed" }]);
    return { slot, rpcUrl: mainnetRpcUrl };
  }

  async function buildResearchMemoTx({ account, memoText }) {
    if (!validateSolanaPubkey(account)) {
      throw new BadRequestError("Invalid Solana Base58 public key for account");
    }

    const cleanMemo = String(memoText || "SurviveSol|CG").slice(0, 256);
    const memoBytes = Buffer.from(cleanMemo, "utf8");

    const bhResult = await rpcCall(devnetRpcUrl, "getLatestBlockhash", [{ commitment: "finalized" }]);
    const recentBlockhash = bhResult?.value?.blockhash;
    const lastValidBlockHeight = bhResult?.value?.lastValidBlockHeight ?? null;
    if (!recentBlockhash) {
      throw new Error("Devnet RPC did not return recentBlockhash");
    }

    const payerBytes = decodeBase58(account);
    const memoProgBytes = decodeBase58(MEMO_V2_PROGRAM_ID);
    const blockhashBytes = decodeBase58(recentBlockhash);
    if (blockhashBytes.length !== 32) {
      throw new Error("Invalid Devnet blockhash byte length");
    }

    const memoLenCompact = encodeCompactU16(memoBytes.length);

    // Legacy Transaction Message:
    // Header [1, 0, 1] -> 1 signer (payer), 0 readonly signed, 1 readonly unsigned (Memo v2)
    // Account keys [2, ...payer, ...memoProg]
    // Recent blockhash (32 bytes)
    // Instructions [1, programIdIndex=1, accountCount=1, accountIdx=0, ...memoLenCompact, ...memoBytes]
    const message = Buffer.concat([
      Buffer.from([1, 0, 1]),
      Buffer.from([2]),
      Buffer.from(payerBytes),
      Buffer.from(memoProgBytes),
      Buffer.from(blockhashBytes),
      Buffer.from([1, 1, 1, 0]),
      Buffer.from(memoLenCompact),
      memoBytes,
    ]);

    // Wire transaction: compact-u16(1 signature) + 64 zeroed signature bytes + message
    const txBytes = Buffer.concat([
      Buffer.from([1]),
      Buffer.alloc(64, 0),
      message,
    ]);

    return {
      network: "devnet",
      rpcUrl: devnetRpcUrl,
      programId: MEMO_V2_PROGRAM_ID,
      account,
      memoText: cleanMemo,
      recentBlockhash,
      lastValidBlockHeight,
      transactionBase64: txBytes.toString("base64"),
      byteLength: txBytes.length,
    };
  }

  return {
    auditMintsOnChain,
    probeMainnetSlot,
    buildResearchMemoTx,
  };
}

/**
 * Decode a Base64 legacy Solana Memo v2 transaction for deterministic verification.
 */
export function decodeLegacyMemoTx(base64Tx) {
  const buf = Buffer.from(base64Tx, "base64");
  let offset = 0;

  const sigCount = decodeCompactU16(buf, offset);
  offset += sigCount.bytesRead;
  const signatures = [];
  for (let i = 0; i < sigCount.value; i += 1) {
    signatures.push(encodeBase58(buf.subarray(offset, offset + 64)));
    offset += 64;
  }

  const numRequiredSignatures = buf[offset];
  const numReadonlySigned = buf[offset + 1];
  const numReadonlyUnsigned = buf[offset + 2];
  offset += 3;

  const keyCount = decodeCompactU16(buf, offset);
  offset += keyCount.bytesRead;
  const accountKeys = [];
  for (let i = 0; i < keyCount.value; i += 1) {
    accountKeys.push(encodeBase58(buf.subarray(offset, offset + 32)));
    offset += 32;
  }

  const recentBlockhash = encodeBase58(buf.subarray(offset, offset + 32));
  offset += 32;

  const ixCount = decodeCompactU16(buf, offset);
  offset += ixCount.bytesRead;
  const instructions = [];
  for (let i = 0; i < ixCount.value; i += 1) {
    const programIdIndex = buf[offset];
    offset += 1;
    const acctLen = decodeCompactU16(buf, offset);
    offset += acctLen.bytesRead;
    const accounts = [];
    for (let j = 0; j < acctLen.value; j += 1) {
      accounts.push(buf[offset + j]);
    }
    offset += acctLen.value;
    const dataLen = decodeCompactU16(buf, offset);
    offset += dataLen.bytesRead;
    const dataBuf = buf.subarray(offset, offset + dataLen.value);
    offset += dataLen.value;

    instructions.push({
      programId: accountKeys[programIdIndex],
      accounts: accounts.map((idx) => accountKeys[idx]),
      memoText: dataBuf.toString("utf8"),
    });
  }

  return {
    header: { numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned },
    signatures,
    accountKeys,
    recentBlockhash,
    instructions,
  };
}
