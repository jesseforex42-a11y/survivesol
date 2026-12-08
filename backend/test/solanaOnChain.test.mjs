import assert from "node:assert/strict";
import test from "node:test";
import {
  BadRequestError,
  createSolanaAuditor,
  decodeBase58,
  decodeLegacyMemoTx,
  decodeSplMintAccount,
  encodeBase58,
  MEMO_V2_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  validateSolanaPubkey,
} from "../src/solanaOnChain.mjs";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

function makeSyntheticMintBuffer({
  mintAuthority = null,
  freezeAuthority = null,
  supply = 1_000_000_000n,
  decimals = 6,
  isInitialized = true,
}) {
  const buf = Buffer.alloc(82, 0);
  if (mintAuthority) {
    buf.writeUInt32LE(1, 0);
    Buffer.from(decodeBase58(mintAuthority)).copy(buf, 4);
  }
  buf.writeBigUInt64LE(supply, 36);
  buf.writeUInt8(decimals, 44);
  buf.writeUInt8(isInitialized ? 1 : 0, 45);
  if (freezeAuthority) {
    buf.writeUInt32LE(1, 46);
    Buffer.from(decodeBase58(freezeAuthority)).copy(buf, 50);
  }
  return buf;
}

test("decodeSplMintAccount decodes active Mint & Freeze authority bytes accurately", () => {
  const auth = "11111111111111111111111111111112";
  const buf = makeSyntheticMintBuffer({
    mintAuthority: auth,
    freezeAuthority: auth,
    supply: 8_500_000_000n,
    decimals: 6,
  });
  const decoded = decodeSplMintAccount(buf, SPL_TOKEN_PROGRAM_ID);
  assert.equal(decoded.tokenProgram, "SPL Token");
  assert.equal(decoded.mintAuthorityActive, true);
  assert.equal(decoded.mintAuthorityRevoked, false);
  assert.equal(decoded.mintAuthorityPubkey, auth);
  assert.equal(decoded.freezeAuthorityActive, true);
  assert.equal(decoded.freezeAuthorityRevoked, false);
  assert.equal(decoded.decimals, 6);
  assert.equal(decoded.supplyRaw, "8500000000");
  assert.equal(decoded.isInitialized, true);
});

test("decodeSplMintAccount decodes revoked Mint & Freeze authority (0/0) and Token-2022 program", () => {
  const buf = makeSyntheticMintBuffer({
    mintAuthority: null,
    freezeAuthority: null,
    supply: 999_999_000_000n,
    decimals: 9,
  });
  const decoded = decodeSplMintAccount(buf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.equal(decoded.tokenProgram, "Token-2022");
  assert.equal(decoded.mintAuthorityRevoked, true);
  assert.equal(decoded.mintAuthorityActive, false);
  assert.equal(decoded.freezeAuthorityRevoked, true);
  assert.equal(decoded.freezeAuthorityActive, false);
  assert.equal(decoded.decimals, 9);
});

test("decodeSplMintAccount rejects truncated buffers < 82 bytes", () => {
  assert.throws(() => decodeSplMintAccount(Buffer.alloc(40)), /expected >= 82/);
});

test("Base58 encode/decode roundtrip and validateSolanaPubkey check 32-byte keys", () => {
  const decoded = decodeBase58(USDC_MINT);
  assert.equal(decoded.length, 32);
  assert.equal(encodeBase58(decoded), USDC_MINT);
  assert.equal(validateSolanaPubkey(USDC_MINT), true);
  assert.equal(validateSolanaPubkey(BONK_MINT), true);
  assert.equal(validateSolanaPubkey("not-a-valid-key!0OIl"), false);
  assert.equal(validateSolanaPubkey("1111"), false);
});

test("buildResearchMemoTx encodes valid Solana Devnet SPL Memo v2 transaction", async () => {
  const mockBlockhash = "BEZvpYHF5UddTYvVWLEkPshLkv9FXkcWEihxyaeiNYAw";
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { value: { blockhash: mockBlockhash, lastValidBlockHeight: 517831400 } },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );

  const auditor = createSolanaAuditor({ fetchFn: mockFetch });
  const memoText = "SurviveSol|N:84|ALIVE:41.7%|REVOKED:92.9%|SHA:1a2b3c4d|CG";
  const res = await auditor.buildResearchMemoTx({ account: BONK_MINT, memoText });

  assert.equal(res.network, "devnet");
  assert.equal(res.programId, MEMO_V2_PROGRAM_ID);
  assert.equal(res.recentBlockhash, mockBlockhash);

  const decoded = decodeLegacyMemoTx(res.transactionBase64);
  assert.deepEqual(decoded.header, {
    numRequiredSignatures: 1,
    numReadonlySigned: 0,
    numReadonlyUnsigned: 1,
  });
  assert.equal(decoded.accountKeys[0], BONK_MINT);
  assert.equal(decoded.accountKeys[1], MEMO_V2_PROGRAM_ID);
  assert.equal(decoded.recentBlockhash, mockBlockhash);
  assert.equal(decoded.instructions.length, 1);
  assert.equal(decoded.instructions[0].programId, MEMO_V2_PROGRAM_ID);
  assert.equal(decoded.instructions[0].memoText, memoText);
});

test("buildResearchMemoTx rejects invalid Base58 pubkey with BadRequestError (HTTP 400)", async () => {
  const auditor = createSolanaAuditor();
  await assert.rejects(
    () => auditor.buildResearchMemoTx({ account: "invalid_wallet_0OIl", memoText: "test" }),
    (err) => err instanceof BadRequestError && err.statusCode === 400
  );
});

test("LIVE Solana Mainnet SPL Mint decode verifies USDC (1/1 active) and BONK (0/0 revoked)", async () => {
  const auditor = createSolanaAuditor();
  const audit = await auditor.auditMintsOnChain([USDC_MINT, BONK_MINT]);

  assert.equal(audit.batchesFailed, 0);
  assert.equal(audit.auditedCount, 2);

  const usdc = audit.resultsByMint[USDC_MINT];
  assert.equal(usdc.mintAuthorityActive, true);
  assert.equal(usdc.freezeAuthorityActive, true);
  assert.equal(usdc.decimals, 6);

  const bonk = audit.resultsByMint[BONK_MINT];
  assert.equal(bonk.mintAuthorityRevoked, true);
  assert.equal(bonk.freezeAuthorityRevoked, true);
  assert.equal(bonk.decimals, 5);
});
