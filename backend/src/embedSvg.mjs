/**
 * Publication-ready 800x420 SVG Research Card for Substack / Mirror / GitHub writers.
 * AlphaRail Studio — SurviveSol
 */

import { escapeXml } from "./sanitize.mjs";
import { fmtUsd } from "./survivalAnalytics.mjs";

const VENUE_COLORS = {
  "PumpSwap / Pump.fun": "#34d399",
  "Meteora (DLMM/DBC)": "#38bdf8",
  "Raydium (CLMM/AMM/LaunchLab)": "#a78bfa",
  "Orca Whirlpool": "#fbbf24",
  "Other DEX": "#94a3b8",
};

function shortVenueLabel(venue) {
  if (venue.startsWith("PumpSwap")) return "PumpSwap / Pump.fun";
  if (venue.startsWith("Meteora")) return "Meteora (DLMM/DBC)";
  if (venue.startsWith("Raydium")) return "Raydium (CLMM/LaunchLab)";
  if (venue.startsWith("Orca")) return "Orca Whirlpool";
  return venue;
}

/**
 * Render an 800x420 embeddable SVG card summarizing live Solana launchpad survival rates.
 */
export function renderSurvivalCardSvg(study) {
  const summary = study?.summary || {
    totalPools: 0,
    aliveCount: 0,
    aliveRatePct: 0,
    revokedMintAuthorityPct: 0,
  };
  const thresholds = study?.thresholds || { minTvlUsd: 25000 };
  const venues = Array.isArray(study?.venues) ? study.venues.slice(0, 5) : [];
  const ageCohorts = Array.isArray(study?.ageCohorts) ? study.ageCohorts : [];
  const capturedUtc = escapeXml((study?.capturedAt || new Date().toISOString()).replace("T", " ").slice(0, 16) + " UTC");
  const hash8 = escapeXml((study?.snapshotHash || "00000000").slice(0, 8));
  const sourceBadge = escapeXml(String(study?.dataSource || "live").toUpperCase());

  const barStartX = 240;
  const barMaxWidth = 310;
  const rowStartY = 118;
  const rowStepY = 38;

  const venueRowsSvg = venues
    .map((v, idx) => {
      const y = rowStartY + idx * rowStepY;
      const color = VENUE_COLORS[v.venue] || "#38bdf8";
      const pctVal = Math.max(0, Math.min(100, Number(v.aliveRatePct || 0)));
      const fillWidth = Math.max(pctVal > 0 ? 6 : 0, Math.round((pctVal / 100) * barMaxWidth));
      const label = escapeXml(shortVenueLabel(v.venue));
      const tvlText = escapeXml(fmtUsd(v.medianTvlUsd || 0));
      const revokedText = v.auditedMintCount > 0 ? `${v.revokedMintAuthorityPct}%` : "n/a";

      return `
  <g transform="translate(0, ${y})">
    <text x="32" y="16" fill="#f8fafc" font-size="13.5" font-weight="600">${label}</text>
    <text x="32" y="31" fill="#94a3b8" font-size="11">n=${v.poolCount} pools · ${v.aliveCount} alive</text>
    <rect x="${barStartX}" y="6" width="${barMaxWidth}" height="16" rx="8" fill="#1e293b"/>
    <rect x="${barStartX}" y="6" width="${fillWidth}" height="16" rx="8" fill="${color}"/>
    <text x="${barStartX + barMaxWidth + 14}" y="19" fill="#f8fafc" font-size="13.5" font-weight="700">${pctVal.toFixed(1)}%</text>
    <text x="${barStartX + barMaxWidth + 74}" y="19" fill="#cbd5e1" font-size="11.5">Med ${tvlText}</text>
    <text x="${barStartX + barMaxWidth + 160}" y="19" fill="#94a3b8" font-size="11">Mint Rev: ${escapeXml(revokedText)}</text>
  </g>`;
    })
    .join("");

  const cohortStripSvg = ageCohorts
    .slice(0, 4)
    .map((c, idx) => {
      const x = 32 + idx * 186;
      return `
  <g transform="translate(${x}, 334)">
    <rect x="0" y="0" width="174" height="44" rx="8" fill="#0f172a" stroke="#1e293b" stroke-width="1"/>
    <text x="12" y="18" fill="#94a3b8" font-size="10.5" font-weight="600">${escapeXml(c.label)} (n=${c.count})</text>
    <text x="12" y="34" fill="#34d399" font-size="12.5" font-weight="700">${Number(c.survivalRatePct || 0).toFixed(1)}% alive</text>
    <text x="98" y="34" fill="#cbd5e1" font-size="10.5">Med ${escapeXml(fmtUsd(c.medianTvlUsd || 0))}</text>
  </g>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420" role="img" aria-label="SurviveSol Live Solana Launchpad Survival Card">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#070b14"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <rect width="800" height="420" rx="16" fill="url(#bgGrad)"/>
  <rect x="1" y="1" width="798" height="418" rx="15" fill="none" stroke="#1e293b" stroke-width="1.5"/>

  <!-- Header -->
  <g font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif">
    <text x="32" y="38" fill="#34d399" font-size="11" font-weight="700" letter-spacing="1.4">SURVIVESOL · LIVE SOLANA LAUNCHPAD OBSERVATORY</text>
    <text x="32" y="64" fill="#f8fafc" font-size="21" font-weight="700">Liquidity Survival by DEX Venue (Alive ≥ ${escapeXml(fmtUsd(thresholds.minTvlUsd))} TVL)</text>

    <!-- Summary Pills -->
    <rect x="574" y="22" width="194" height="44" rx="10" fill="#111c33" stroke="#1e293b" stroke-width="1"/>
    <text x="588" y="40" fill="#94a3b8" font-size="10.5" font-weight="600">COHORT N=${summary.totalPools} · ${sourceBadge}</text>
    <text x="588" y="57" fill="#34d399" font-size="12.5" font-weight="700">${Number(summary.aliveRatePct || 0).toFixed(1)}% ALIVE · ${Number(summary.revokedMintAuthorityPct || 0).toFixed(1)}% REVOKED</text>

    <!-- Table Column Headers -->
    <text x="32" y="102" fill="#64748b" font-size="10.5" font-weight="700" letter-spacing="0.8">LAUNCHPAD / VENUE</text>
    <text x="240" y="102" fill="#64748b" font-size="10.5" font-weight="700" letter-spacing="0.8">SURVIVAL RATE (ALIVE ≥ ${escapeXml(fmtUsd(thresholds.minTvlUsd))})</text>
    <text x="564" y="102" fill="#64748b" font-size="10.5" font-weight="700" letter-spacing="0.8">ALIVE</text>
    <text x="624" y="102" fill="#64748b" font-size="10.5" font-weight="700" letter-spacing="0.8">MED TVL</text>
    <text x="710" y="102" fill="#64748b" font-size="10.5" font-weight="700" letter-spacing="0.8">SPL MINT</text>
    <line x1="32" y1="110" x2="768" y2="110" stroke="#1e293b" stroke-width="1"/>

    ${venueRowsSvg}

    <!-- Age Cohort Strip -->
    <text x="32" y="324" fill="#64748b" font-size="10.5" font-weight="700" letter-spacing="0.8">AGE-COHORT SURVIVAL CLIFF</text>
    ${cohortStripSvg}

    <!-- Footer -->
    <line x1="32" y1="390" x2="768" y2="390" stroke="#1e293b" stroke-width="1"/>
    <text x="32" y="407" fill="#94a3b8" font-size="10.5">${capturedUtc} · SHA ${hash8}</text>
    <text x="768" y="407" text-anchor="end" fill="#cbd5e1" font-size="10.5" font-weight="600">Data powered by CoinGecko API · SurviveSol by AlphaRail Studio</text>
  </g>
</svg>
`;
}
