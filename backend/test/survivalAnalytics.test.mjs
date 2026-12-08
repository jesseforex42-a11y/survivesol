import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSurvivalStudy,
  classifyPool,
  computeSnapshotHash,
  DEFAULT_THRESHOLDS,
  median,
  parseThresholds,
  pct,
  studyToCsv,
} from "../src/survivalAnalytics.mjs";

function makeSamplePools() {
  return [
    {
      poolAddress: "Pool111111111111111111111111111111111111111",
      mint: "Mint111111111111111111111111111111111111111",
      symbol: "ALPHA",
      name: "Alpha Token",
      quoteSymbol: "SOL",
      dexId: "pumpswap",
      venue: "PumpSwap / Pump.fun",
      ageDays: 0.4,
      poolCreatedAt: "2026-12-08T02:00:00Z",
      tvlUsd: 40000,
      volume24hUsd: 12000,
      priceUsd: 0.12,
      priceChange24hPct: 18.5,
      fdvUsd: 120000,
      buys24h: 35,
      sells24h: 15,
      tx24h: 50,
    },
    {
      poolAddress: "Pool222222222222222222222222222222222222222",
      mint: "Mint222222222222222222222222222222222222222",
      symbol: "ZOMB",
      name: "Zombie Coin",
      quoteSymbol: "SOL",
      dexId: "pump-fun",
      venue: "PumpSwap / Pump.fun",
      ageDays: 3.2,
      poolCreatedAt: "2026-12-05T02:00:00Z",
      tvlUsd: 8000,
      volume24hUsd: 2100,
      priceUsd: 0.004,
      priceChange24hPct: -42.0,
      fdvUsd: 24000,
      buys24h: 10,
      sells24h: 8,
      tx24h: 18,
    },
    {
      poolAddress: "Pool333333333333333333333333333333333333333",
      mint: "Mint333333333333333333333333333333333333333",
      symbol: "RUG",
      name: "Rug Drained",
      quoteSymbol: "SOL",
      dexId: "pump-fun",
      venue: "PumpSwap / Pump.fun",
      ageDays: 0.2,
      poolCreatedAt: "2026-12-08T06:00:00Z",
      tvlUsd: 450,
      volume24hUsd: 900,
      priceUsd: 0.0001,
      priceChange24hPct: -96.0,
      fdvUsd: 1000,
      buys24h: 12,
      sells24h: 2,
      tx24h: 14,
    },
    {
      poolAddress: "Pool444444444444444444444444444444444444444",
      mint: "Mint444444444444444444444444444444444444444",
      symbol: "HONEY",
      name: "Honeypot Trap",
      quoteSymbol: "USDC",
      dexId: "meteora-dbc",
      venue: "Meteora (DLMM/DBC)",
      ageDays: 0.8,
      poolCreatedAt: "2026-12-07T16:00:00Z",
      tvlUsd: 65000,
      volume24hUsd: 22000,
      priceUsd: 1.2,
      priceChange24hPct: 99.0,
      fdvUsd: 650000,
      buys24h: 25,
      sells24h: 0,
      tx24h: 25,
    },
    {
      poolAddress: "Pool555555555555555555555555555555555555555",
      mint: "Mint555555555555555555555555555555555555555",
      symbol: "RAYLIVE",
      name: "Raydium Survivor",
      quoteSymbol: "SOL",
      dexId: "raydium-clmm",
      venue: "Raydium (CLMM/AMM/LaunchLab)",
      ageDays: 45.0,
      poolCreatedAt: "2026-10-24T00:00:00Z",
      tvlUsd: 350000,
      volume24hUsd: 520000,
      priceUsd: 2.5,
      priceChange24hPct: 5.2,
      fdvUsd: 1400000,
      buys24h: 400,
      sells24h: 380,
      tx24h: 780,
    },
    {
      poolAddress: "Pool666666666666666666666666666666666666666",
      mint: "Mint666666666666666666666666666666666666666",
      symbol: "ORCAX",
      name: "Orca Deep",
      quoteSymbol: "USDC",
      dexId: "orca",
      venue: "Orca Whirlpool",
      ageDays: 14.5,
      poolCreatedAt: "2026-11-24T00:00:00Z",
      tvlUsd: 180000,
      volume24hUsd: 210000,
      priceUsd: 0.9,
      priceChange24hPct: 3.1,
      fdvUsd: 540000,
      buys24h: 120,
      sells24h: 110,
      tx24h: 230,
    },
  ];
}

test("classifyPool distinguishes ALIVE, ZOMBIE, DEAD, and honeypot buys>=5 & sells===0", () => {
  const pools = makeSamplePools();
  assert.deepEqual(classifyPool(pools[0], DEFAULT_THRESHOLDS), { status: "ALIVE", honeypotSignal: false });
  assert.deepEqual(classifyPool(pools[1], DEFAULT_THRESHOLDS), { status: "ZOMBIE", honeypotSignal: false });
  assert.deepEqual(classifyPool(pools[2], DEFAULT_THRESHOLDS), { status: "DEAD", honeypotSignal: false });
  assert.deepEqual(classifyPool(pools[3], DEFAULT_THRESHOLDS), { status: "DEAD", honeypotSignal: true });
});

test("median and pct handle odd, even, and empty inputs cleanly", () => {
  assert.equal(median([]), 0);
  assert.equal(median([10]), 10);
  assert.equal(median([30, 10, 20]), 20);
  assert.equal(median([40, 10, 30, 20]), 25);
  assert.equal(pct(1, 3), 33.3);
  assert.equal(pct(5, 0), 0);
});

test("buildSurvivalStudy computes exact age cohorts and honeypot counts", () => {
  const pools = makeSamplePools();
  const study = buildSurvivalStudy({ pools, mintAuditMap: {} });
  assert.equal(study.summary.totalPools, 6);
  assert.equal(study.summary.aliveCount, 3);
  assert.equal(study.summary.zombieCount, 1);
  assert.equal(study.summary.deadCount, 2);
  assert.equal(study.summary.honeypotSignalCount, 1);

  const lt24h = study.ageCohorts.find((c) => c.key === "lt_24h");
  assert.equal(lt24h.count, 3);
  assert.equal(lt24h.aliveCount, 1);
  assert.equal(lt24h.deadCount, 2);
  assert.equal(lt24h.honeypotSignalCount, 1);
  assert.equal(lt24h.survivalRatePct, 33.3);

  const d30Plus = study.ageCohorts.find((c) => c.key === "d30_plus");
  assert.equal(d30Plus.count, 1);
  assert.equal(d30Plus.survivalRatePct, 100);
});

test("buildSurvivalStudy computes venue matrix with on-chain SPL Mint audit percentages", () => {
  const pools = makeSamplePools();
  const mintAuditMap = {
    Mint111111111111111111111111111111111111111: { mintAuthorityRevoked: true, freezeAuthorityRevoked: true, tokenProgram: "SPL Token" },
    Mint222222222222222222222222222222222222222: { mintAuthorityRevoked: false, freezeAuthorityRevoked: true, tokenProgram: "SPL Token" },
    Mint555555555555555555555555555555555555555: { mintAuthorityRevoked: true, freezeAuthorityRevoked: false, tokenProgram: "Token-2022" },
  };
  const study = buildSurvivalStudy({ pools, mintAuditMap });

  assert.equal(study.summary.auditedMintCount, 3);
  assert.equal(study.summary.revokedMintAuthorityPct, 66.7);
  assert.equal(study.summary.revokedFreezeAuthorityPct, 66.7);

  const pumpVenue = study.venues.find((v) => v.venue === "PumpSwap / Pump.fun");
  assert.equal(pumpVenue.poolCount, 3);
  assert.equal(pumpVenue.auditedMintCount, 2);
  assert.equal(pumpVenue.revokedMintAuthorityPct, 50);
  assert.equal(pumpVenue.revokedFreezeAuthorityPct, 100);

  const rayVenue = study.venues.find((v) => v.venue.startsWith("Raydium"));
  assert.equal(rayVenue.survived7dPlusCount, 1);
  assert.equal(rayVenue.aliveRatePct, 100);
});

test("parseThresholds allows custom threshold recomputation", () => {
  const pools = makeSamplePools();
  const thresholds = parseThresholds({ minTvl: "100000", minVol: "100000" });
  assert.equal(thresholds.minTvlUsd, 100000);
  assert.equal(thresholds.minVolUsd, 100000);

  const study = buildSurvivalStudy({ pools, thresholds });
  // Only Raydium (350K TVL) & Orca (180K TVL) survive at 100K bar
  assert.equal(study.summary.aliveCount, 2);
  assert.equal(study.summary.zombieCount, 2);
});

test("buildSurvivalStudy handles zero-pool edge case without NaN", () => {
  const study = buildSurvivalStudy({ pools: [] });
  assert.equal(study.summary.totalPools, 0);
  assert.equal(study.summary.aliveRatePct, 0);
  assert.equal(study.summary.medianTvlUsd, 0);
  assert.equal(study.ageCohorts.length, 4);
  assert.equal(study.insights[0].id, "empty_cohort");
});

test("computeSnapshotHash is deterministic and order-independent over pool ordering", () => {
  const pools = makeSamplePools();
  const s1 = buildSurvivalStudy({ pools });
  const s2 = buildSurvivalStudy({ pools: [...pools].reverse() });
  assert.equal(s1.snapshotHash.length, 64);
  assert.equal(s1.snapshotHash, s2.snapshotHash);

  const mutated = makeSamplePools();
  mutated[0].tvlUsd = 999999;
  const s3 = buildSurvivalStudy({ pools: mutated });
  assert.notEqual(s1.snapshotHash, s3.snapshotHash);
});

test("generateInsights and shareThreadText contain AlphaRail Studio & CoinGecko attribution", () => {
  const pools = makeSamplePools();
  const study = buildSurvivalStudy({ pools });
  assert.ok(study.insights.length >= 3);
  assert.ok(study.shareThreadText.includes("CoinGecko API"));
  assert.ok(study.shareThreadText.includes("AlphaRail Studio"));
  assert.equal(study.studio, "AlphaRail Studio");
});

test("studyToCsv serializes pools cleanly with RFC-4180 headers", () => {
  const pools = makeSamplePools();
  const study = buildSurvivalStudy({ pools });
  const csv = studyToCsv(study);
  const lines = csv.trim().split("\n");
  assert.equal(lines.length, 7); // 1 header + 6 pools
  assert.ok(lines[0].startsWith("symbol,name,mint,poolAddress,venue,"));
  assert.ok(lines.some((l) => l.includes("ALPHA") && l.includes("ALIVE")));
  assert.ok(lines.some((l) => l.includes("HONEY") && l.includes("DEAD,true")));
});

test("parseThresholds falls back safely on invalid or negative values", () => {
  const t = parseThresholds({ minTvl: "-500", minVol: "not-a-number" });
  assert.equal(t.minTvlUsd, DEFAULT_THRESHOLDS.minTvlUsd);
  assert.equal(t.minVolUsd, DEFAULT_THRESHOLDS.minVolUsd);
});
