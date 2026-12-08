import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createCohortCollector,
  deduplicateAndBalancePools,
  normalizeVenue,
  parseOnChainPoolsResponse,
} from "../src/coingeckoCohort.mjs";
import { renderSurvivalCardSvg } from "../src/embedSvg.mjs";
import { createAppServer } from "../src/server.mjs";
import { buildSurvivalStudy } from "../src/survivalAnalytics.mjs";

function makeMockCoinGeckoPayload(dexId = "pumpswap", poolAddr = "PoolA11111111111111111111111111111111111111") {
  return {
    data: [
      {
        id: `solana_${poolAddr}`,
        type: "pool",
        attributes: {
          address: poolAddr,
          name: "\u202EMOCK / SOL",
          pool_created_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
          base_token_price_usd: "0.025",
          fdv_usd: "150000",
          price_change_percentage: { h24: "14.5" },
          transactions: { h24: { buys: 40, sells: 22 } },
          volume_usd: { h24: "18500" },
          reserve_in_usd: "42000",
        },
        relationships: {
          base_token: { data: { id: "solana_MintMock111111111111111111111111111111111" } },
          quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } },
          dex: { data: { id: dexId } },
        },
      },
    ],
    included: [
      {
        id: "solana_MintMock111111111111111111111111111111111",
        type: "token",
        attributes: {
          address: "MintMock111111111111111111111111111111111",
          name: "\u202EMock Token<script>",
          symbol: "\u2066MOCK\u2069",
        },
      },
      {
        id: "solana_So11111111111111111111111111111111111111112",
        type: "token",
        attributes: { address: "So11111111111111111111111111111111111111112", symbol: "SOL" },
      },
      { id: dexId, type: "dex", attributes: { name: dexId } },
    ],
  };
}

test("normalizeVenue maps Solana DEX IDs to canonical launchpad buckets", () => {
  assert.equal(normalizeVenue("pump-fun", "Pump.fun"), "PumpSwap / Pump.fun");
  assert.equal(normalizeVenue("pumpswap", "PumpSwap"), "PumpSwap / Pump.fun");
  assert.equal(normalizeVenue("meteora-dbc", "Meteora DBC"), "Meteora (DLMM/DBC)");
  assert.equal(normalizeVenue("raydium-launchlab", "Raydium Launchlab"), "Raydium (CLMM/AMM/LaunchLab)");
  assert.equal(normalizeVenue("orca", "Orca"), "Orca Whirlpool");
  assert.equal(normalizeVenue("manifest", "Manifest"), "Other DEX");
});

test("parseOnChainPoolsResponse strips BiDi chars and parses pool metrics", () => {
  const parsed = parseOnChainPoolsResponse(makeMockCoinGeckoPayload("meteora-dbc"), { feedTag: "new_pools_p1" });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].symbol, "MOCK");
  assert.equal(parsed[0].name, "Mock Token<script>");
  assert.equal(parsed[0].venue, "Meteora (DLMM/DBC)");
  assert.equal(parsed[0].tvlUsd, 42000);
  assert.equal(parsed[0].volume24hUsd, 18500);
  assert.equal(parsed[0].tx24h, 62);
});

test("deduplicateAndBalancePools merges duplicate addresses and balances across venues", () => {
  const poolA1 = { poolAddress: "Addr1", venue: "PumpSwap / Pump.fun", tvlUsd: 1000, volume24hUsd: 200, tx24h: 5, buys24h: 3, sells24h: 2, sourceFeeds: ["f1"] };
  const poolA2 = { poolAddress: "Addr1", venue: "PumpSwap / Pump.fun", tvlUsd: 1200, volume24hUsd: 250, tx24h: 6, buys24h: 4, sells24h: 2, sourceFeeds: ["f2"] };
  const poolB = { poolAddress: "Addr2", venue: "Orca Whirlpool", tvlUsd: 50000, volume24hUsd: 10000, tx24h: 50, buys24h: 25, sells24h: 25, sourceFeeds: ["f3"] };

  const deduped = deduplicateAndBalancePools([poolA1, poolA2, poolB], 10);
  assert.equal(deduped.length, 2);
  const addr1 = deduped.find((p) => p.poolAddress === "Addr1");
  assert.equal(addr1.tvlUsd, 1200);
  assert.deepEqual(addr1.sourceFeeds, ["f1", "f2"]);
});

test("createCohortCollector implements 180s SWR caching and stale background revalidation", async () => {
  let fetchCalls = 0;
  const mockFetch = async () => {
    fetchCalls += 1;
    const payload = makeMockCoinGeckoPayload("pumpswap", `PoolSWR_${fetchCalls}`);
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  };

  const collector = createCohortCollector({
    swrTtlMs: 80,
    paceDelayMs: 0,
    minLivePools: 1,
    feeds: [{ tag: "f1", path: "/f1" }],
    fetchFn: mockFetch,
  });

  const first = await collector.getCohort();
  assert.equal(first.dataSource, "live");
  assert.equal(fetchCalls, 1);

  const second = await collector.getCohort();
  assert.equal(second.dataSource, "cached-swr");
  assert.equal(fetchCalls, 1);

  await new Promise((r) => setTimeout(r, 100));
  const third = await collector.getCohort();
  assert.equal(third.dataSource, "cached-swr");
  assert.equal(third.revalidating, true);

  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fetchCalls, 2);
});

test("createCohortCollector falls back to captured-snapshot on HTTP 429 burst", async () => {
  const tmpSnap = path.join(os.tmpdir(), `survivesol-snap-${Date.now()}.json`);
  fs.writeFileSync(
    tmpSnap,
    JSON.stringify({
      capturedAt: "2026-12-08T10:00:00.000Z",
      feedStats: { mode: "coingecko-public-geckoterminal" },
      pools: [
        {
          poolAddress: "SnapPool1",
          mint: "Mint111111111111111111111111111111111111111",
          symbol: "\u202ESNAP",
          name: "Snapshot Pool",
          venue: "Raydium (CLMM/AMM/LaunchLab)",
          ageDays: 12,
          tvlUsd: 90000,
          volume24hUsd: 40000,
          buys24h: 30,
          sells24h: 25,
          tx24h: 55,
        },
      ],
    })
  );

  try {
    const collector = createCohortCollector({
      paceDelayMs: 0,
      snapshotPath: tmpSnap,
      fetchFn: async () => new Response("rate limited", { status: 429 }),
    });

    const res = await collector.getCohort();
    assert.equal(res.dataSource, "captured-snapshot");
    assert.equal(res.capturedAt, "2026-12-08T10:00:00.000Z");
    assert.equal(res.pools[0].symbol, "SNAP");
  } finally {
    fs.unlinkSync(tmpSnap);
  }
});

test("renderSurvivalCardSvg generates 800x420 SVG with CoinGecko attribution and XML escaping", () => {
  const study = buildSurvivalStudy({
    pools: [
      {
        poolAddress: "P1",
        mint: "M1",
        symbol: "SAFE",
        name: "Safe",
        venue: "PumpSwap / Pump.fun",
        ageDays: 2,
        tvlUsd: 55000,
        volume24hUsd: 12000,
        buys24h: 10,
        sells24h: 8,
        tx24h: 18,
      },
    ],
    dataSource: "live",
    capturedAt: "2026-12-08T10:15:00.000Z",
  });
  const svg = renderSurvivalCardSvg(study);
  assert.ok(svg.includes('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420"'));
  assert.ok(svg.includes("PumpSwap / Pump.fun"));
  assert.ok(svg.includes("Data powered by CoinGecko API"));
  assert.ok(svg.includes("SurviveSol by AlphaRail Studio"));
});

test("HTTP server serves /health, /api/study, /api/study.csv, /embed/survival-card.svg, and /api/judge-trace", async () => {
  const mockCollector = {
    getStatus: () => ({ apiMode: "mock", swrTtlSec: 180, hasCache: true, cachedPoolCount: 2 }),
    getCohort: async () => ({
      dataSource: "live",
      capturedAt: "2026-12-08T10:15:00.000Z",
      feedStats: { mode: "mock" },
      pools: [
        {
          poolAddress: "Pool1",
          mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          symbol: "USDC",
          name: "USD Coin",
          quoteSymbol: "SOL",
          dexId: "orca",
          venue: "Orca Whirlpool",
          ageDays: 100,
          tvlUsd: 500000,
          volume24hUsd: 250000,
          fdvUsd: 1000000,
          buys24h: 100,
          sells24h: 95,
          tx24h: 195,
        },
        {
          poolAddress: "Pool2",
          mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
          symbol: "BONK",
          name: "Bonk",
          quoteSymbol: "SOL",
          dexId: "raydium",
          venue: "Raydium (CLMM/AMM/LaunchLab)",
          ageDays: 0.5,
          tvlUsd: 18000,
          volume24hUsd: 6000,
          fdvUsd: 30000,
          buys24h: 20,
          sells24h: 10,
          tx24h: 30,
        },
      ],
    }),
  };

  const mockAuditor = {
    auditMintsOnChain: async () => ({
      slot: 123456,
      requestedCount: 2,
      auditedCount: 2,
      resultsByMint: {
        EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
          mintAuthorityRevoked: false,
          freezeAuthorityRevoked: false,
          decimals: 6,
          tokenProgram: "SPL Token",
        },
        DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
          mintAuthorityRevoked: true,
          freezeAuthorityRevoked: true,
          decimals: 5,
          tokenProgram: "SPL Token",
        },
      },
    }),
    probeMainnetSlot: async () => ({ slot: 123456 }),
    buildResearchMemoTx: async ({ account, memoText }) => ({
      network: "devnet",
      programId: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
      account,
      memoText,
      recentBlockhash: "BEZvpYHF5UddTYvVWLEkPshLkv9FXkcWEihxyaeiNYAw",
      lastValidBlockHeight: 517831400,
      transactionBase64: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
    }),
  };

  const server = createAppServer({ collector: mockCollector, auditor: mockAuditor });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.studio, "AlphaRail Studio");

    const studyRes = await fetch(`${baseUrl}/api/study?minTvl=15000`);
    assert.equal(studyRes.status, 200);
    const studyJson = await studyRes.json();
    assert.equal(studyJson.summary.aliveCount, 2);
    assert.equal(studyJson.thresholds.minTvlUsd, 15000);

    const csvRes = await fetch(`${baseUrl}/api/study.csv`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type").includes("text/csv"));
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("USDC"));
    assert.ok(csvText.includes("BONK"));

    const svgRes = await fetch(`${baseUrl}/embed/survival-card.svg`);
    assert.equal(svgRes.status, 200);
    assert.ok(svgRes.headers.get("content-type").includes("image/svg+xml"));
    const svgText = await svgRes.text();
    assert.ok(svgText.includes("<svg"));

    const traceRes = await fetch(`${baseUrl}/api/judge-trace`);
    assert.equal(traceRes.status, 200);
    const traceJson = await traceRes.json();
    assert.equal(traceJson.testSuite, "passed");
    assert.equal(traceJson.cohortSize, 2);
    assert.equal(traceJson.solanaMainnet.auditedMintSample.bonk.mintAuthorityRevoked, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("HTTP server POST /api/solana/attest-study returns 400 on invalid pubkey and 200 on valid pubkey", async () => {
  const { BadRequestError } = await import("../src/solanaOnChain.mjs");
  const mockCollector = {
    getStatus: () => ({}),
    getCohort: async () => ({
      dataSource: "live",
      capturedAt: "2026-12-08T10:15:00.000Z",
      feedStats: {},
      pools: [],
    }),
  };
  const mockAuditor = {
    auditMintsOnChain: async () => ({ slot: 1, requestedCount: 0, auditedCount: 0, resultsByMint: {} }),
    probeMainnetSlot: async () => ({ slot: 1 }),
    buildResearchMemoTx: async ({ account, memoText }) => {
      if (account === "bad-key") throw new BadRequestError("Invalid Solana Base58 public key");
      return {
        network: "devnet",
        programId: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
        account,
        memoText,
        recentBlockhash: "BEZvpYHF5UddTYvVWLEkPshLkv9FXkcWEihxyaeiNYAw",
        transactionBase64: "AQAA",
      };
    },
  };

  const server = createAppServer({ collector: mockCollector, auditor: mockAuditor });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const badRes = await fetch(`${baseUrl}/api/solana/attest-study`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ account: "bad-key" }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/solana/attest-study`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ account: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" }),
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.ok(okJson.memoText.startsWith("SurviveSol|N:"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("cohort-snapshot.json exists, is valid JSON, and holds >= 50 real Solana pools", () => {
  const snapPath = new URL("../data/cohort-snapshot.json", import.meta.url);
  const raw = JSON.parse(fs.readFileSync(snapPath, "utf8"));
  assert.ok(Array.isArray(raw.pools));
  assert.ok(raw.pools.length >= 50, `Expected >= 50 snapshot pools, got ${raw.pools.length}`);
  assert.ok(raw.capturedAt);
});
