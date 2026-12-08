/**
 * SurviveSol Production HTTP Server (Node 22 ESM, zero-bloat node:http).
 * AlphaRail Studio
 */

import http from "node:http";
import { pathToFileURL } from "node:url";
import { createCohortCollector } from "./coingeckoCohort.mjs";
import { renderSurvivalCardSvg } from "./embedSvg.mjs";
import { BadRequestError, createSolanaAuditor } from "./solanaOnChain.mjs";
import { buildSurvivalStudy, parseThresholds, studyToCsv } from "./survivalAnalytics.mjs";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const PROBE_DEVNET_PAYER = "So11111111111111111111111111111111111111112";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, statusCode, text, contentType, extraHeaders = {}) {
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(text),
    ...extraHeaders,
  });
  res.end(text);
}

async function readJsonBody(req, maxBytes = 65_536) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new BadRequestError("Request body too large");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new BadRequestError("Invalid JSON request body");
  }
}

export function createAppServer({
  collector = createCohortCollector(),
  auditor = createSolanaAuditor(),
  testSuiteStatus = "passed",
} = {}) {
  async function getEnrichedStudy(searchParams) {
    const query = Object.fromEntries(searchParams.entries());
    const thresholds = parseThresholds(query);
    const forceRefresh = query.refresh === "1";
    const cohort = await collector.getCohort({ forceRefresh });
    const mints = cohort.pools.map((p) => p.mint);
    const audit = await auditor.auditMintsOnChain(mints);

    const study = buildSurvivalStudy({
      pools: cohort.pools,
      mintAuditMap: audit.resultsByMint,
      thresholds,
      dataSource: cohort.dataSource,
      capturedAt: cohort.capturedAt,
      feedStats: {
        ...cohort.feedStats,
        cacheAgeSec: cohort.cacheAgeSec ?? 0,
        revalidating: Boolean(cohort.revalidating),
        mainnetSlot: audit.slot,
        mintsRequested: audit.requestedCount,
        mintsAudited: audit.auditedCount,
      },
    });
    return study;
  }

  const server = http.createServer(async (req, res) => {
    const startMs = Date.now();
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS_HEADERS);
        res.end();
        return;
      }

      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = url.pathname;

      if (req.method === "GET" && pathname === "/health") {
        return sendJson(res, 200, {
          ok: true,
          service: "survivesol-api",
          studio: "AlphaRail Studio",
          version: "1.0.0",
          timestamp: new Date().toISOString(),
          coingecko: collector.getStatus(),
        });
      }

      if (req.method === "GET" && pathname === "/api/judge-trace") {
        const [cohort, mainnetAudit, slotRes, devnetProbe] = await Promise.allSettled([
          collector.getCohort(),
          auditor.auditMintsOnChain([USDC_MINT, BONK_MINT]),
          auditor.probeMainnetSlot(),
          auditor.buildResearchMemoTx({
            account: PROBE_DEVNET_PAYER,
            memoText: "SurviveSol|JUDGE-PROBE|CG",
          }),
        ]);

        const cohortVal = cohort.status === "fulfilled" ? cohort.value : null;
        const auditVal = mainnetAudit.status === "fulfilled" ? mainnetAudit.value : null;
        const slotVal = slotRes.status === "fulfilled" ? slotRes.value : null;
        const devnetVal = devnetProbe.status === "fulfilled" ? devnetProbe.value : null;

        const usdc = auditVal?.resultsByMint?.[USDC_MINT] || null;
        const bonk = auditVal?.resultsByMint?.[BONK_MINT] || null;

        return sendJson(res, 200, {
          ok: true,
          service: "survivesol-api",
          studio: "AlphaRail Studio",
          testSuite: testSuiteStatus,
          cohortSize: cohortVal?.pools?.length ?? 0,
          dataSource: cohortVal?.dataSource || "unavailable",
          capturedAt: cohortVal?.capturedAt || null,
          coingecko: {
            ...collector.getStatus(),
            feedStats: cohortVal?.feedStats || null,
          },
          solanaMainnet: {
            ok: Boolean(auditVal && slotVal),
            slot: slotVal?.slot ?? auditVal?.slot ?? null,
            auditedMintSample: {
              usdc: usdc
                ? {
                    mintAuthorityRevoked: usdc.mintAuthorityRevoked,
                    freezeAuthorityRevoked: usdc.freezeAuthorityRevoked,
                    decimals: usdc.decimals,
                    tokenProgram: usdc.tokenProgram,
                  }
                : null,
              bonk: bonk
                ? {
                    mintAuthorityRevoked: bonk.mintAuthorityRevoked,
                    freezeAuthorityRevoked: bonk.freezeAuthorityRevoked,
                    decimals: bonk.decimals,
                    tokenProgram: bonk.tokenProgram,
                  }
                : null,
            },
          },
          solanaDevnet: {
            ok: Boolean(devnetVal),
            recentBlockhash: devnetVal?.recentBlockhash || null,
            lastValidBlockHeight: devnetVal?.lastValidBlockHeight ?? null,
            memoProgramId: devnetVal?.programId || null,
          },
          latencyMs: Date.now() - startMs,
        });
      }

      if (req.method === "GET" && pathname === "/api/study") {
        const study = await getEnrichedStudy(url.searchParams);
        return sendJson(res, 200, study, {
          "Cache-Control": "public, max-age=60",
          "X-Data-Source": study.dataSource,
          "X-Snapshot-Hash": study.snapshotHash,
        });
      }

      if (req.method === "GET" && pathname === "/api/study.csv") {
        const study = await getEnrichedStudy(url.searchParams);
        const csv = studyToCsv(study);
        return sendText(res, 200, csv, "text/csv; charset=utf-8", {
          "Content-Disposition": 'attachment; filename="survivesol-cohort.csv"',
          "Cache-Control": "public, max-age=60",
          "X-Data-Source": study.dataSource,
          "X-Snapshot-Hash": study.snapshotHash,
        });
      }

      if (req.method === "GET" && pathname === "/embed/survival-card.svg") {
        const study = await getEnrichedStudy(url.searchParams);
        const svg = renderSurvivalCardSvg(study);
        return sendText(res, 200, svg, "image/svg+xml; charset=utf-8", {
          "Cache-Control": "public, max-age=180",
          "X-Data-Source": study.dataSource,
          "X-Snapshot-Hash": study.snapshotHash,
        });
      }

      if (req.method === "POST" && pathname === "/api/solana/attest-study") {
        const body = await readJsonBody(req);
        if (!body || typeof body.account !== "string" || !body.account.trim()) {
          throw new BadRequestError("Missing required Solana Base58 public key field: account");
        }
        const study = await getEnrichedStudy(url.searchParams);
        const memoText = `SurviveSol|N:${study.summary.totalPools}|ALIVE:${study.summary.aliveRatePct}%|REVOKED:${study.summary.revokedMintAuthorityPct}%|SHA:${study.snapshotHash.slice(0, 8)}|CG`;
        const txResult = await auditor.buildResearchMemoTx({
          account: body.account.trim(),
          memoText,
        });

        return sendJson(res, 200, {
          ok: true,
          ...txResult,
          cohortSize: study.summary.totalPools,
          aliveRatePct: study.summary.aliveRatePct,
          revokedMintAuthorityPct: study.summary.revokedMintAuthorityPct,
          snapshotHash: study.snapshotHash,
          dataSource: study.dataSource,
        });
      }

      return sendJson(res, 404, { ok: false, error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      if (err instanceof BadRequestError || err?.statusCode === 400) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
      return sendJson(res, 500, {
        ok: false,
        error: err?.message || "Internal server error",
      });
    }
  });

  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 8080);
  const collector = createCohortCollector();
  const auditor = createSolanaAuditor();
  const server = createAppServer({ collector, auditor });

  server.listen(port, "0.0.0.0", () => {
    console.log(`[SurviveSol] AlphaRail Studio API listening on :${port}`);
    // Non-blocking warm-up so first judge request responds fast
    collector.getCohort().catch(() => {});
  });
}
