/**
 * Live Multi-DEX Solana Pool Cohort Collector & 180s SWR Cache.
 * Dual-mode: CoinGecko Pro On-Chain (COINGECKO_API_KEY) OR Public CoinGecko On-Chain (api.geckoterminal.com).
 * AlphaRail Studio — SurviveSol
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sanitizeText } from "./sanitize.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SNAPSHOT_PATH = path.resolve(__dirname, "../data/cohort-snapshot.json");

export const PUBLIC_ONCHAIN_BASE = "https://api.geckoterminal.com/api/v2";
export const PRO_ONCHAIN_BASE = "https://pro-api.coingecko.com/api/v3/onchain";

export const DEFAULT_SWR_TTL_MS = 180_000;
export const DEFAULT_PACE_DELAY_MS = 350;
export const MAX_COHORT_POOLS = 150;

export const COHORT_FEEDS = [
  // Wave 1: Cover every major DEX venue + fresh/trending pools first
  { tag: "new_pools_p1", path: "/networks/solana/new_pools?include=base_token,quote_token,dex&page=1" },
  { tag: "trending_p1", path: "/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1" },
  { tag: "pumpswap_p1", path: "/networks/solana/dexes/pumpswap/pools?include=base_token,quote_token,dex&page=1" },
  { tag: "meteora_p1", path: "/networks/solana/dexes/meteora/pools?include=base_token,quote_token,dex&page=1" },
  { tag: "raydium_p1", path: "/networks/solana/dexes/raydium/pools?include=base_token,quote_token,dex&page=1" },
  { tag: "orca_p1", path: "/networks/solana/dexes/orca/pools?include=base_token,quote_token,dex&page=1" },
  // Wave 2: Deepen pagination across launches, movers, and venues
  { tag: "new_pools_p2", path: "/networks/solana/new_pools?include=base_token,quote_token,dex&page=2" },
  { tag: "new_pools_p3", path: "/networks/solana/new_pools?include=base_token,quote_token,dex&page=3" },
  { tag: "trending_p2", path: "/networks/solana/trending_pools?include=base_token,quote_token,dex&page=2" },
  { tag: "pumpswap_p2", path: "/networks/solana/dexes/pumpswap/pools?include=base_token,quote_token,dex&page=2" },
  { tag: "meteora_p2", path: "/networks/solana/dexes/meteora/pools?include=base_token,quote_token,dex&page=2" },
  { tag: "raydium_p2", path: "/networks/solana/dexes/raydium/pools?include=base_token,quote_token,dex&page=2" },
];

export const CANONICAL_VENUES = [
  "PumpSwap / Pump.fun",
  "Meteora (DLMM/DBC)",
  "Raydium (CLMM/AMM/LaunchLab)",
  "Orca Whirlpool",
  "Other DEX",
];

export function normalizeVenue(dexId, dexName = "") {
  const hay = `${dexId || ""} ${dexName || ""}`.toLowerCase();
  if (hay.includes("pump")) return "PumpSwap / Pump.fun";
  if (hay.includes("meteora")) return "Meteora (DLMM/DBC)";
  if (hay.includes("raydium")) return "Raydium (CLMM/AMM/LaunchLab)";
  if (hay.includes("orca") || hay.includes("whirlpool")) return "Orca Whirlpool";
  return "Other DEX";
}

function stripSolanaPrefix(id) {
  if (!id || typeof id !== "string") return "";
  return id.startsWith("solana_") ? id.slice("solana_".length) : id;
}

function toFiniteNumber(val, fallback = 0) {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toInt(val, fallback = 0) {
  const n = parseInt(val ?? fallback, 10);
  return Number.isFinite(n) ? n : fallback;
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/**
 * Parse a single CoinGecko On-Chain / GeckoTerminal JSON:API response into normalized pool entries.
 */
export function parseOnChainPoolsResponse(payload, { feedTag = "unknown", nowMs = Date.now() } = {}) {
  if (!payload || !Array.isArray(payload.data)) return [];

  const includedMap = new Map();
  if (Array.isArray(payload.included)) {
    for (const item of payload.included) {
      if (item && item.type && item.id) {
        includedMap.set(`${item.type}:${item.id}`, item);
      }
    }
  }

  const out = [];
  for (const item of payload.data) {
    if (!item || item.type !== "pool" || !item.attributes) continue;
    const attr = item.attributes;
    const rel = item.relationships || {};

    const baseId = rel.base_token?.data?.id || "";
    const quoteId = rel.quote_token?.data?.id || "";
    const dexRefId = rel.dex?.data?.id || "";

    const baseToken = includedMap.get(`token:${baseId}`);
    const quoteToken = includedMap.get(`token:${quoteId}`);
    const dexObj = includedMap.get(`dex:${dexRefId}`);

    const poolAddress = sanitizeText(attr.address || stripSolanaPrefix(item.id), {
      maxLength: 64,
      fallback: "",
    });
    const mint = sanitizeText(baseToken?.attributes?.address || stripSolanaPrefix(baseId), {
      maxLength: 64,
      fallback: "",
    });
    const quoteMint = sanitizeText(quoteToken?.attributes?.address || stripSolanaPrefix(quoteId), {
      maxLength: 64,
      fallback: "",
    });

    if (!poolAddress || !mint) continue;

    const rawPairName = sanitizeText(attr.name || "", { maxLength: 96, fallback: "" });
    const [pairBase = "", pairQuote = ""] = rawPairName.split("/").map((s) => s.trim());

    const symbol = sanitizeText(baseToken?.attributes?.symbol || pairBase || "TOKEN", {
      maxLength: 32,
      fallback: "TOKEN",
    });
    const name = sanitizeText(baseToken?.attributes?.name || rawPairName || symbol, {
      maxLength: 64,
      fallback: symbol,
    });
    const quoteSymbol = sanitizeText(quoteToken?.attributes?.symbol || pairQuote || "SOL", {
      maxLength: 16,
      fallback: "SOL",
    });

    const dexId = sanitizeText(dexRefId || "unknown", { maxLength: 48, fallback: "unknown" });
    const dexName = sanitizeText(dexObj?.attributes?.name || dexId, {
      maxLength: 48,
      fallback: dexId,
    });
    const venue = normalizeVenue(dexId, dexName);

    const createdMs = Date.parse(attr.pool_created_at || "");
    const poolCreatedAt = Number.isFinite(createdMs) ? new Date(createdMs).toISOString() : null;
    const ageDays = Number.isFinite(createdMs)
      ? Math.max(0, Number(((nowMs - createdMs) / 86_400_000).toFixed(4)))
      : 0;

    const tvlUsd = Math.max(0, toFiniteNumber(attr.reserve_in_usd, 0));
    const volume24hUsd = Math.max(0, toFiniteNumber(attr.volume_usd?.h24, 0));
    const priceUsd = Math.max(0, toFiniteNumber(attr.base_token_price_usd, 0));
    const priceChange24hPct = toFiniteNumber(attr.price_change_percentage?.h24, 0);
    const fdvUsd = Math.max(0, toFiniteNumber(attr.fdv_usd ?? attr.market_cap_usd, 0));

    const h24Tx = attr.transactions?.h24 || {};
    const buys24h = Math.max(0, toInt(h24Tx.buys, 0));
    const sells24h = Math.max(0, toInt(h24Tx.sells, 0));
    const tx24h = buys24h + sells24h;

    out.push({
      poolAddress,
      mint,
      quoteMint,
      symbol,
      name,
      quoteSymbol,
      dexId,
      dexName,
      venue,
      poolCreatedAt,
      ageDays,
      tvlUsd: Number(tvlUsd.toFixed(2)),
      volume24hUsd: Number(volume24hUsd.toFixed(2)),
      priceUsd,
      priceChange24hPct: Number(priceChange24hPct.toFixed(2)),
      fdvUsd: Number(fdvUsd.toFixed(2)),
      buys24h,
      sells24h,
      tx24h,
      sourceFeeds: [feedTag],
    });
  }

  return out;
}

/**
 * Deduplicate pools by poolAddress, merging sourceFeeds and keeping valid metrics,
 * then select up to maxPools prioritizing balanced representation across venues & age cohorts.
 */
export function deduplicateAndBalancePools(pools, maxPools = MAX_COHORT_POOLS) {
  const byAddress = new Map();

  for (const pool of pools) {
    if (!pool || !pool.poolAddress) continue;
    const existing = byAddress.get(pool.poolAddress);
    if (!existing) {
      byAddress.set(pool.poolAddress, {
        ...pool,
        sourceFeeds: [...new Set(pool.sourceFeeds || [])],
      });
    } else {
      const mergedFeeds = [...new Set([...existing.sourceFeeds, ...(pool.sourceFeeds || [])])];
      byAddress.set(pool.poolAddress, {
        ...existing,
        tvlUsd: Math.max(existing.tvlUsd, pool.tvlUsd),
        volume24hUsd: Math.max(existing.volume24hUsd, pool.volume24hUsd),
        tx24h: Math.max(existing.tx24h, pool.tx24h),
        buys24h: Math.max(existing.buys24h, pool.buys24h),
        sells24h: Math.max(existing.sells24h, pool.sells24h),
        sourceFeeds: mergedFeeds,
      });
    }
  }

  const all = [...byAddress.values()];
  if (all.length <= maxPools) return all;

  // Round-robin pick across venue buckets so no single high-volume feed crowds out others
  const buckets = new Map();
  for (const venue of CANONICAL_VENUES) buckets.set(venue, []);
  for (const pool of all) {
    const bucket = buckets.get(pool.venue) || buckets.get("Other DEX");
    bucket.push(pool);
  }

  const selected = [];
  const seen = new Set();
  let addedInRound = true;
  while (selected.length < maxPools && addedInRound) {
    addedInRound = false;
    for (const venue of CANONICAL_VENUES) {
      const bucket = buckets.get(venue);
      while (bucket.length > 0) {
        const candidate = bucket.shift();
        if (!seen.has(candidate.poolAddress)) {
          seen.add(candidate.poolAddress);
          selected.push(candidate);
          addedInRound = true;
          break;
        }
      }
      if (selected.length >= maxPools) break;
    }
  }

  return selected;
}

/**
 * Create a stateful CoinGecko cohort collector with 180s SWR caching and snapshot fallback.
 */
export function createCohortCollector({
  apiKey = process.env.COINGECKO_API_KEY || "",
  swrTtlMs = DEFAULT_SWR_TTL_MS,
  paceDelayMs = DEFAULT_PACE_DELAY_MS,
  maxPools = MAX_COHORT_POOLS,
  snapshotPath = DEFAULT_SNAPSHOT_PATH,
  fetchFn = globalThis.fetch,
  feeds = COHORT_FEEDS,
  minLivePools = 20,
  requestTimeoutMs = 4500,
} = {}) {
  let cache = null; // { payload, fetchedAtMs, origin: "live" | "captured-snapshot" }
  let inflightRefresh = null;

  const isPro = Boolean(apiKey && apiKey.trim());
  const baseUrl = isPro ? PRO_ONCHAIN_BASE : PUBLIC_ONCHAIN_BASE;
  const apiMode = isPro ? "coingecko-pro-onchain" : "coingecko-public-geckoterminal";

  function loadCapturedSnapshot() {
    try {
      if (!fs.existsSync(snapshotPath)) return null;
      const raw = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
      if (!raw || !Array.isArray(raw.pools) || raw.pools.length === 0) return null;
      // Re-sanitize all text fields defensively when loading from disk
      const pools = raw.pools.map((p) => ({
        ...p,
        symbol: sanitizeText(p.symbol, { maxLength: 32, fallback: "TOKEN" }),
        name: sanitizeText(p.name, { maxLength: 64, fallback: "Unknown" }),
        quoteSymbol: sanitizeText(p.quoteSymbol, { maxLength: 16, fallback: "SOL" }),
        venue: normalizeVenue(p.dexId, p.dexName || p.venue),
      }));
      return {
        pools,
        capturedAt: raw.capturedAt || new Date().toISOString(),
        feedStats: raw.feedStats || { ok: 0, failed: 0, mode: apiMode },
      };
    } catch {
      return null;
    }
  }

  async function fetchSingleFeed(feed, nowMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    const headers = {
      accept: "application/json",
      "user-agent": "SurviveSol/1.0 (AlphaRail Studio)",
    };
    if (isPro) {
      headers["x-cg-pro-api-key"] = apiKey.trim();
    }

    try {
      const res = await fetchFn(`${baseUrl}${feed.path}`, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
      if (!res.ok) {
        return { ok: false, status: res.status, tag: feed.tag, pools: [] };
      }
      const json = await res.json();
      const pools = parseOnChainPoolsResponse(json, { feedTag: feed.tag, nowMs });
      return { ok: true, status: res.status, tag: feed.tag, pools };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        tag: feed.tag,
        error: err?.name === "AbortError" ? "timeout" : err?.message || "fetch_error",
        pools: [],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshFromUpstream() {
    const nowMs = Date.now();
    const capturedAt = new Date(nowMs).toISOString();
    const collected = [];
    let okCount = 0;
    let failCount = 0;
    let rateLimited = false;

    for (let i = 0; i < feeds.length; i += 1) {
      if (i > 0) {
        await sleep(paceDelayMs);
      }
      const result = await fetchSingleFeed(feeds[i], nowMs);
      if (result.ok) {
        okCount += 1;
        collected.push(...result.pools);
      } else {
        failCount += 1;
        if (result.status === 429) {
          rateLimited = true;
          // Break immediately on 429 so we do not hammer an exhausted rate-limit bucket
          break;
        }
      }
    }

    const deduped = deduplicateAndBalancePools(collected, maxPools);

    if (deduped.length >= minLivePools) {
      const payload = {
        pools: deduped,
        capturedAt,
        feedStats: {
          mode: apiMode,
          feedsTotal: feeds.length,
          feedsOk: okCount,
          feedsFailed: failCount,
          rateLimited,
        },
      };
      cache = { payload, fetchedAtMs: Date.now(), origin: "live" };
      return { ...payload, dataSource: "live", cacheAgeSec: 0, revalidating: false };
    }

    // Fallback: keep stale live cache if we have one, otherwise captured snapshot
    if (cache && cache.payload?.pools?.length > 0) {
      const ageSec = Math.round((Date.now() - cache.fetchedAtMs) / 1000);
      return {
        ...cache.payload,
        dataSource: cache.origin === "live" ? "cached-swr" : "captured-snapshot",
        cacheAgeSec: ageSec,
        revalidating: false,
        fallbackReason: rateLimited ? "upstream_429" : "upstream_unavailable",
      };
    }

    const snap = loadCapturedSnapshot();
    if (snap) {
      cache = { payload: snap, fetchedAtMs: Date.now(), origin: "captured-snapshot" };
      return {
        ...snap,
        dataSource: "captured-snapshot",
        cacheAgeSec: 0,
        revalidating: false,
        fallbackReason: rateLimited ? "upstream_429" : "upstream_unavailable",
      };
    }

    return {
      pools: [],
      capturedAt,
      feedStats: {
        mode: apiMode,
        feedsTotal: feeds.length,
        feedsOk: okCount,
        feedsFailed: failCount,
        rateLimited,
      },
      dataSource: "live",
      cacheAgeSec: 0,
      revalidating: false,
    };
  }

  function triggerBackgroundRefresh() {
    if (!inflightRefresh) {
      inflightRefresh = refreshFromUpstream().finally(() => {
        inflightRefresh = null;
      });
    }
    return inflightRefresh;
  }

  async function getCohort({ forceRefresh = false } = {}) {
    if (!forceRefresh && cache) {
      const ageMs = Date.now() - cache.fetchedAtMs;
      const ageSec = Math.max(0, Math.round(ageMs / 1000));
      const label = cache.origin === "live" ? "cached-swr" : "captured-snapshot";
      if (ageMs < swrTtlMs) {
        return {
          ...cache.payload,
          dataSource: label,
          cacheAgeSec: ageSec,
          revalidating: Boolean(inflightRefresh),
        };
      }
      // Stale: serve immediately and revalidate in background
      triggerBackgroundRefresh();
      return {
        ...cache.payload,
        dataSource: label,
        cacheAgeSec: ageSec,
        revalidating: true,
      };
    }

    if (inflightRefresh) {
      return inflightRefresh;
    }

    return triggerBackgroundRefresh();
  }

  function getStatus() {
    const ageSec = cache ? Math.max(0, Math.round((Date.now() - cache.fetchedAtMs) / 1000)) : null;
    return {
      apiMode,
      swrTtlSec: Math.round(swrTtlMs / 1000),
      paceDelayMs,
      hasCache: Boolean(cache),
      cacheOrigin: cache?.origin || null,
      cacheAgeSec: ageSec,
      cachedPoolCount: cache?.payload?.pools?.length || 0,
      capturedAt: cache?.payload?.capturedAt || null,
      revalidating: Boolean(inflightRefresh),
      snapshotExists: fs.existsSync(snapshotPath),
    };
  }

  return {
    getCohort,
    getStatus,
    refreshFromUpstream,
  };
}
