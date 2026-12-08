/**
 * Empirical Solana Launchpad Survival Analytics & Editorial Insight Engine.
 * AlphaRail Studio — SurviveSol
 */

import { createHash } from "node:crypto";
import { CANONICAL_VENUES } from "./coingeckoCohort.mjs";
import { escapeCsvCell, sanitizeText } from "./sanitize.mjs";

export const DEFAULT_THRESHOLDS = Object.freeze({
  minTvlUsd: 25000,
  minVolUsd: 5000,
  zombieFloorTvlUsd: 1000,
  minTx24h: 10,
});

export const AGE_COHORTS = [
  { key: "lt_24h", label: "< 24h", minDays: 0, maxDays: 1 },
  { key: "d1_7", label: "1–7 days", minDays: 1, maxDays: 7 },
  { key: "d7_30", label: "7–30 days", minDays: 7, maxDays: 30 },
  { key: "d30_plus", label: "30d+", minDays: 30, maxDays: Infinity },
];

export function parseThresholds(query = {}) {
  const toPosNum = (raw, fallback, min = 0, max = 1e9) => {
    if (raw === undefined || raw === null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) return fallback;
    return n;
  };
  return {
    minTvlUsd: toPosNum(query.minTvl ?? query.minTvlUsd, DEFAULT_THRESHOLDS.minTvlUsd, 100, 1e8),
    minVolUsd: toPosNum(query.minVol ?? query.minVolUsd, DEFAULT_THRESHOLDS.minVolUsd, 0, 1e8),
    zombieFloorTvlUsd: toPosNum(
      query.zombieFloor ?? query.zombieFloorTvlUsd,
      DEFAULT_THRESHOLDS.zombieFloorTvlUsd,
      0,
      1e7
    ),
    minTx24h: toPosNum(query.minTx24h, DEFAULT_THRESHOLDS.minTx24h, 0, 1e6),
  };
}

export function median(numbers) {
  if (!Array.isArray(numbers) || numbers.length === 0) return 0;
  const valid = numbers.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  const val = valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  return Number(val.toFixed(2));
}

export function pct(part, total) {
  if (!total || total <= 0) return 0;
  return Number(((part / total) * 100).toFixed(1));
}

export function fmtUsd(n) {
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Classify a pool into ALIVE, ZOMBIE, or DEAD using transparent survival rules.
 */
export function classifyPool(pool, thresholds = DEFAULT_THRESHOLDS) {
  const tvl = Number(pool.tvlUsd || 0);
  const vol = Number(pool.volume24hUsd || 0);
  const buys = Number(pool.buys24h || 0);
  const sells = Number(pool.sells24h || 0);
  const tx24h = Number(pool.tx24h ?? buys + sells);

  const honeypotSignal = buys >= 5 && sells === 0;
  if (tvl < thresholds.zombieFloorTvlUsd || honeypotSignal) {
    return { status: "DEAD", honeypotSignal };
  }

  const twoWayActivity = sells > 0 || tx24h >= thresholds.minTx24h;
  if (tvl >= thresholds.minTvlUsd && vol >= thresholds.minVolUsd && twoWayActivity) {
    return { status: "ALIVE", honeypotSignal: false };
  }

  return { status: "ZOMBIE", honeypotSignal: false };
}

function getAgeCohortKey(ageDays) {
  const age = Number.isFinite(ageDays) && ageDays >= 0 ? ageDays : 0;
  for (const cohort of AGE_COHORTS) {
    if (age >= cohort.minDays && age < cohort.maxDays) return cohort.key;
  }
  return "d30_plus";
}

function computeCohortStats(key, label, items) {
  const count = items.length;
  const aliveCount = items.filter((p) => p.status === "ALIVE").length;
  const zombieCount = items.filter((p) => p.status === "ZOMBIE").length;
  const deadCount = items.filter((p) => p.status === "DEAD").length;
  const honeypotSignalCount = items.filter((p) => p.honeypotSignal).length;

  const fdvToTvlRatios = items
    .filter((p) => p.tvlUsd > 0 && p.fdvUsd > 0)
    .map((p) => p.fdvUsd / p.tvlUsd);

  return {
    key,
    label,
    count,
    aliveCount,
    zombieCount,
    deadCount,
    survivalRatePct: pct(aliveCount, count),
    zombieRatePct: pct(zombieCount, count),
    deadRatePct: pct(deadCount, count),
    medianTvlUsd: median(items.map((p) => p.tvlUsd)),
    medianVol24hUsd: median(items.map((p) => p.volume24hUsd)),
    medianFdvToTvlRatio: median(fdvToTvlRatios),
    honeypotSignalCount,
  };
}

function computeVenueStats(venue, items) {
  const poolCount = items.length;
  const aliveCount = items.filter((p) => p.status === "ALIVE").length;
  const zombieCount = items.filter((p) => p.status === "ZOMBIE").length;
  const deadCount = items.filter((p) => p.status === "DEAD").length;
  const survived7dPlusCount = items.filter((p) => p.ageDays >= 7 && p.status === "ALIVE").length;

  const volToTvlRatios = items
    .filter((p) => p.tvlUsd > 0)
    .map((p) => p.volume24hUsd / p.tvlUsd);

  const audited = items.filter((p) => p.mintAuthorityRevoked !== null);
  const revokedMintCount = audited.filter((p) => p.mintAuthorityRevoked === true).length;
  const revokedFreezeCount = audited.filter((p) => p.freezeAuthorityRevoked === true).length;

  return {
    venue,
    poolCount,
    aliveCount,
    zombieCount,
    deadCount,
    aliveRatePct: pct(aliveCount, poolCount),
    zombieRatePct: pct(zombieCount, poolCount),
    deadRatePct: pct(deadCount, poolCount),
    survived7dPlusCount,
    medianAgeDays: median(items.map((p) => p.ageDays)),
    medianTvlUsd: median(items.map((p) => p.tvlUsd)),
    medianVol24hUsd: median(items.map((p) => p.volume24hUsd)),
    volToTvlMedian: median(volToTvlRatios),
    auditedMintCount: audited.length,
    revokedMintAuthorityPct: pct(revokedMintCount, audited.length),
    revokedFreezeAuthorityPct: pct(revokedFreezeCount, audited.length),
  };
}

/**
 * Compute deterministic SHA-256 snapshot digest over canonical pool metrics & thresholds.
 */
export function computeSnapshotHash(enrichedPools, thresholds) {
  const canonical = enrichedPools
    .map((p) => ({
      poolAddress: p.poolAddress,
      mint: p.mint,
      venue: p.venue,
      tvlUsd: p.tvlUsd,
      volume24hUsd: p.volume24hUsd,
      status: p.status,
      mintAuthorityRevoked: p.mintAuthorityRevoked,
      freezeAuthorityRevoked: p.freezeAuthorityRevoked,
    }))
    .sort((a, b) => a.poolAddress.localeCompare(b.poolAddress));

  return createHash("sha256")
    .update(JSON.stringify({ thresholds, pools: canonical }))
    .digest("hex");
}

function generateInsights({ summary, ageCohorts, venues, enrichedPools, thresholds }) {
  if (enrichedPools.length === 0) {
    return [
      {
        id: "empty_cohort",
        category: "Data Status",
        headline: "No pools matched the current dataset.",
        metric: "0 pools",
        body: "Live CoinGecko feeds and snapshot fallback returned zero pools. Retry shortly.",
      },
    ];
  }

  const insights = [];
  const lt24h = ageCohorts.find((c) => c.key === "lt_24h");
  const d7_30 = ageCohorts.find((c) => c.key === "d7_30");
  const d30Plus = ageCohorts.find((c) => c.key === "d30_plus");

  // 1. Age survival cliff / survivorship gradient
  const olderCohort = d30Plus && d30Plus.count > 0 ? d30Plus : d7_30;
  if (lt24h && lt24h.count > 0 && olderCohort && olderCohort.count > 0) {
    const gap = Number((olderCohort.survivalRatePct - lt24h.survivalRatePct).toFixed(1));
    const direction = gap >= 0 ? "higher" : "lower";
    insights.push({
      id: "age_survival_cliff",
      category: "Age Gradient",
      headline: `Fresh <24h launches survive at ${lt24h.survivalRatePct}% vs ${olderCohort.survivalRatePct}% for ${olderCohort.label} pools`,
      metric: `${lt24h.survivalRatePct}% vs ${olderCohort.survivalRatePct}%`,
      body: `Across ${lt24h.count} pools launched under 24 hours ago, median TVL is ${fmtUsd(lt24h.medianTvlUsd)} and ${lt24h.aliveCount} clear the ${fmtUsd(thresholds.minTvlUsd)} real-liquidity bar. By contrast, ${olderCohort.label} survivors show ${Math.abs(gap)} percentage points ${direction} survival (${fmtUsd(olderCohort.medianTvlUsd)} median TVL), proving early volume spikes rarely convert into sticky depth.`,
    });
  } else {
    insights.push({
      id: "cohort_survival_baseline",
      category: "Survival Baseline",
      headline: `Only ${summary.aliveRatePct}% of sampled Solana pools sustain ${fmtUsd(thresholds.minTvlUsd)}+ TVL`,
      metric: `${summary.aliveCount}/${summary.totalPools} ALIVE`,
      body: `Out of ${summary.totalPools} active and newly created pools across Solana DEXs, ${summary.aliveCount} meet two-way liquidity and volume criteria while ${summary.zombieCount + summary.deadCount} remain thin zombies or drained.`,
    });
  }

  // 2. Leading venue by survival / median TVL
  const populatedVenues = venues.filter((v) => v.poolCount >= 3);
  const candidateVenues = populatedVenues.length > 0 ? populatedVenues : venues.filter((v) => v.poolCount > 0);
  if (candidateVenues.length > 0) {
    const topByAlive = [...candidateVenues].sort(
      (a, b) => b.aliveRatePct - a.aliveRatePct || b.medianTvlUsd - a.medianTvlUsd
    )[0];
    const bottomByAlive = [...candidateVenues].sort(
      (a, b) => a.aliveRatePct - b.aliveRatePct || a.medianTvlUsd - b.medianTvlUsd
    )[0];
    insights.push({
      id: "leading_venue_gap",
      category: "Venue Economics",
      headline: `${topByAlive.venue} leads survival at ${topByAlive.aliveRatePct}% (${fmtUsd(topByAlive.medianTvlUsd)} median TVL)`,
      metric: `${topByAlive.aliveRatePct}% ALIVE`,
      body: `Comparing launchpad venues, ${topByAlive.venue} (${topByAlive.poolCount} pools) posts ${topByAlive.aliveRatePct}% alive rate and ${topByAlive.survived7dPlusCount} pools surviving 7d+, compared with ${bottomByAlive.venue} at ${bottomByAlive.aliveRatePct}% alive rate (${fmtUsd(bottomByAlive.medianTvlUsd)} median TVL).`,
    });
  }

  // 3. On-chain SPL Mint & Freeze authority risk
  const audited = enrichedPools.filter((p) => p.mintAuthorityRevoked !== null);
  if (audited.length > 0) {
    const activeMintCount = audited.filter((p) => !p.mintAuthorityRevoked).length;
    const activeFreezeCount = audited.filter((p) => !p.freezeAuthorityRevoked).length;
    const aliveAudited = audited.filter((p) => p.status === "ALIVE");
    const aliveRevokedPct = pct(
      aliveAudited.filter((p) => p.mintAuthorityRevoked).length,
      aliveAudited.length
    );
    insights.push({
      id: "onchain_authority_risk",
      category: "On-Chain Security",
      headline: `${summary.revokedMintAuthorityPct}% of audited mints revoked Mint Authority; ${activeFreezeCount} retain Freeze control`,
      metric: `${activeMintCount} active mint`,
      body: `Live Solana Mainnet SPL Mint decoding across ${audited.length} tokens shows ${activeMintCount} tokens (${pct(activeMintCount, audited.length)}%) still have an active Mint Authority and ${activeFreezeCount} (${pct(activeFreezeCount, audited.length)}%) retain Freeze Authority. Among ALIVE pools, ${aliveRevokedPct}% have revoked Mint Authority.`,
    });
  }

  // 4. Honeypot & Zombie Liquidity Trap
  const honeypotPools = enrichedPools.filter((p) => p.honeypotSignal);
  const nonAlivePct = pct(summary.zombieCount + summary.deadCount, summary.totalPools);
  insights.push({
    id: "zombie_and_honeypot_trap",
    category: "Market Structure",
    headline: `${nonAlivePct}% of pools are Zombie or Dead (${honeypotPools.length} one-way buy-only honeypot signals)`,
    metric: `${summary.zombieCount} ZOMBIE · ${summary.deadCount} DEAD`,
    body: `${summary.zombieCount} pools sit in the thin Zombie tier (<${fmtUsd(thresholds.minTvlUsd)} TVL or weak turnover) and ${summary.deadCount} are Dead (<${fmtUsd(thresholds.zombieFloorTvlUsd)} TVL or zero sells against >=5 buys). Headline launch counts dramatically overstate investable Solana liquidity.`,
  });

  // 5. Turnover & FDV/TVL overhang
  const alivePools = enrichedPools.filter((p) => p.status === "ALIVE" && p.tvlUsd > 0);
  const zombiePools = enrichedPools.filter((p) => p.status === "ZOMBIE" && p.tvlUsd > 0);
  if (alivePools.length > 0) {
    const aliveTurnover = median(alivePools.map((p) => p.volume24hUsd / p.tvlUsd));
    const zombieTurnover = median(zombiePools.map((p) => p.volume24hUsd / p.tvlUsd));
    const aliveFdvTvl = median(
      alivePools.filter((p) => p.fdvUsd > 0).map((p) => p.fdvUsd / p.tvlUsd)
    );
    insights.push({
      id: "turnover_fdv_overhang",
      category: "Capital Efficiency",
      headline: `Surviving ALIVE pools turn over ${aliveTurnover}x TVL daily at ${aliveFdvTvl}x median FDV/TVL`,
      metric: `${aliveTurnover}x Vol/TVL`,
      body: `ALIVE pools generate ${aliveTurnover}x daily Volume-to-TVL turnover (vs ${zombieTurnover}x in Zombie pools) with a median FDV/TVL multiple of ${aliveFdvTvl}x — separating pools backed by genuine depth from thin-float valuations.`,
    });
  }

  return insights.slice(0, 5);
}

function buildShareThreadText({ summary, venues, insights, snapshotHash, capturedAt, thresholds = DEFAULT_THRESHOLDS }) {
  const qualifiedVenues = venues.filter((v) => v.poolCount >= 3);
  const topVenue = [...(qualifiedVenues.length ? qualifiedVenues : venues.filter((v) => v.poolCount > 0))]
    .sort((a, b) => b.aliveRatePct - a.aliveRatePct || b.medianTvlUsd - a.medianTvlUsd)[0];

  const lines = [
    `1/ Solana Launchpad Survival Study (N=${summary.totalPools} live pools via CoinGecko + Mainnet SPL Audit):`,
    `- ALIVE (>= ${fmtUsd(thresholds.minTvlUsd)} TVL + ${fmtUsd(thresholds.minVolUsd)} 24h Vol): ${summary.aliveCount} (${summary.aliveRatePct}%)`,
    `- ZOMBIE (thin depth): ${summary.zombieCount} (${summary.zombieRatePct}%) | DEAD / Honeypot: ${summary.deadCount} (${summary.deadRatePct}%)`,
    "",
    `2/ Venue & On-Chain Reality:`,
    topVenue
      ? `- Top surviving venue: ${topVenue.venue} at ${topVenue.aliveRatePct}% alive (Median TVL ${fmtUsd(topVenue.medianTvlUsd)})`
      : `- Venue breakdown captured across Solana DEXs.`,
    `- On-Chain SPL Mint Audit: ${summary.revokedMintAuthorityPct}% revoked Mint Authority | ${summary.revokedFreezeAuthorityPct}% revoked Freeze Authority`,
    "",
    `3/ Key Takeaway: ${insights[0]?.headline || "Early Solana pools face steep liquidity attrition."}`,
    `Snapshot SHA-256: ${snapshotHash.slice(0, 12)} | UTC: ${capturedAt}`,
    `Data via CoinGecko API · SurviveSol by AlphaRail Studio`,
  ];
  return lines.join("\n");
}

/**
 * Analyze raw pool cohort + on-chain SPL Mint audit map into a complete editorial study.
 */
export function buildSurvivalStudy({
  pools = [],
  mintAuditMap = {},
  thresholds = DEFAULT_THRESHOLDS,
  dataSource = "live",
  capturedAt = new Date().toISOString(),
  feedStats = {},
} = {}) {
  const enrichedPools = pools.map((p) => {
    const audit = mintAuditMap[p.mint] || null;
    const { status, honeypotSignal } = classifyPool(p, thresholds);
    return {
      symbol: sanitizeText(p.symbol, { maxLength: 32, fallback: "TOKEN" }),
      name: sanitizeText(p.name, { maxLength: 64, fallback: "Unknown" }),
      mint: p.mint,
      poolAddress: p.poolAddress,
      quoteSymbol: sanitizeText(p.quoteSymbol, { maxLength: 16, fallback: "SOL" }),
      dexId: p.dexId || "unknown",
      venue: p.venue || "Other DEX",
      ageDays: Number(Number(p.ageDays || 0).toFixed(2)),
      ageCohort: getAgeCohortKey(p.ageDays),
      poolCreatedAt: p.poolCreatedAt || null,
      tvlUsd: Number(Number(p.tvlUsd || 0).toFixed(2)),
      volume24hUsd: Number(Number(p.volume24hUsd || 0).toFixed(2)),
      priceUsd: Number(p.priceUsd || 0),
      priceChange24hPct: Number(Number(p.priceChange24hPct || 0).toFixed(2)),
      fdvUsd: Number(Number(p.fdvUsd || 0).toFixed(2)),
      tx24h: Number(p.tx24h || 0),
      buys24h: Number(p.buys24h || 0),
      sells24h: Number(p.sells24h || 0),
      status,
      honeypotSignal,
      mintAuthorityRevoked: audit ? audit.mintAuthorityRevoked : null,
      freezeAuthorityRevoked: audit ? audit.freezeAuthorityRevoked : null,
      tokenProgram: audit ? audit.tokenProgram : null,
    };
  });

  const totalPools = enrichedPools.length;
  const aliveCount = enrichedPools.filter((p) => p.status === "ALIVE").length;
  const zombieCount = enrichedPools.filter((p) => p.status === "ZOMBIE").length;
  const deadCount = enrichedPools.filter((p) => p.status === "DEAD").length;
  const honeypotSignalCount = enrichedPools.filter((p) => p.honeypotSignal).length;

  const audited = enrichedPools.filter((p) => p.mintAuthorityRevoked !== null);
  const revokedMintCount = audited.filter((p) => p.mintAuthorityRevoked === true).length;
  const revokedFreezeCount = audited.filter((p) => p.freezeAuthorityRevoked === true).length;

  const summary = {
    totalPools,
    aliveCount,
    zombieCount,
    deadCount,
    honeypotSignalCount,
    aliveRatePct: pct(aliveCount, totalPools),
    zombieRatePct: pct(zombieCount, totalPools),
    deadRatePct: pct(deadCount, totalPools),
    medianTvlUsd: median(enrichedPools.map((p) => p.tvlUsd)),
    medianVol24hUsd: median(enrichedPools.map((p) => p.volume24hUsd)),
    auditedMintCount: audited.length,
    revokedMintAuthorityPct: pct(revokedMintCount, audited.length),
    revokedFreezeAuthorityPct: pct(revokedFreezeCount, audited.length),
  };

  const ageCohorts = AGE_COHORTS.map((c) =>
    computeCohortStats(
      c.key,
      c.label,
      enrichedPools.filter((p) => p.ageCohort === c.key)
    )
  );

  const venues = CANONICAL_VENUES.map((venue) =>
    computeVenueStats(
      venue,
      enrichedPools.filter((p) => p.venue === venue)
    )
  ).filter((v) => v.venue !== "Other DEX" || v.poolCount > 0);

  const insights = generateInsights({
    summary,
    ageCohorts,
    venues,
    enrichedPools,
    thresholds,
  });

  const snapshotHash = computeSnapshotHash(enrichedPools, thresholds);
  const shareThreadText = buildShareThreadText({
    summary,
    venues,
    insights,
    snapshotHash,
    capturedAt,
    thresholds,
  });

  return {
    studio: "AlphaRail Studio",
    project: "SurviveSol",
    attribution: "Data powered by CoinGecko API",
    dataSource,
    capturedAt,
    snapshotHash,
    thresholds,
    feedStats,
    summary,
    ageCohorts,
    venues,
    insights,
    shareThreadText,
    pools: enrichedPools,
  };
}

/**
 * Serialize a study's pool cohort into RFC-4180 CSV.
 */
export function studyToCsv(study) {
  const headers = [
    "symbol",
    "name",
    "mint",
    "poolAddress",
    "venue",
    "dexId",
    "ageDays",
    "poolCreatedAt",
    "tvlUsd",
    "volume24hUsd",
    "priceChange24hPct",
    "fdvUsd",
    "tx24h",
    "buys24h",
    "sells24h",
    "status",
    "honeypotSignal",
    "mintAuthorityRevoked",
    "freezeAuthorityRevoked",
    "tokenProgram",
  ];

  const rows = [headers.join(",")];
  for (const p of study.pools || []) {
    const vals = [
      p.symbol,
      p.name,
      p.mint,
      p.poolAddress,
      p.venue,
      p.dexId,
      p.ageDays,
      p.poolCreatedAt || "",
      p.tvlUsd,
      p.volume24hUsd,
      p.priceChange24hPct,
      p.fdvUsd,
      p.tx24h,
      p.buys24h,
      p.sells24h,
      p.status,
      p.honeypotSignal,
      p.mintAuthorityRevoked === null ? "UNKNOWN" : p.mintAuthorityRevoked,
      p.freezeAuthorityRevoked === null ? "UNKNOWN" : p.freezeAuthorityRevoked,
      p.tokenProgram || "UNKNOWN",
    ];
    rows.push(vals.map((v) => escapeCsvCell(v)).join(","));
  }
  return rows.join("\n") + "\n";
}
