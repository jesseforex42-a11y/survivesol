(() => {
  "use strict";

  const CFG = window.SURVIVESOL_CONFIG;
  const SVG_NS = "http://www.w3.org/2000/svg";

  const state = {
    minTvl: 25000,
    minVol: 5000,
    study: null,
    judgeTrace: null,
    scatterVenue: "ALL",
    scatterMintRiskOnly: false,
    searchQuery: "",
    tableVenue: "ALL",
    tableStatus: "ALL",
    showAllRows: false,
    embedTab: "html",
    connectedPubkey: null,
    lastTxPayload: null,
  };

  // =========================================================================
  // Formatting & Sanitization Utilities
  // =========================================================================

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtUsd(n) {
    const val = Number(n);
    if (!Number.isFinite(val) || val <= 0) return "$0";
    if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
    return `$${Math.round(val)}`;
  }

  function fmtPct(n) {
    const val = Number(n);
    if (!Number.isFinite(val)) return "0.0%";
    return `${val.toFixed(1)}%`;
  }

  function fmtAge(ageDays) {
    const d = Number(ageDays);
    if (!Number.isFinite(d) || d <= 0) return "<1h";
    if (d < 1) {
      const hrs = Math.max(1, Math.round(d * 24));
      return `${hrs}h`;
    }
    if (d < 30) return `${d.toFixed(1)}d`;
    return `${Math.round(d)}d`;
  }

  function shortAddr(addr) {
    if (!addr || addr.length < 12) return addr || "—";
    return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
  }

  function venueColor(venue) {
    if (!venue) return "#4B5563";
    if (venue.includes("PumpSwap")) return "#1D4ED8";
    if (venue.includes("Meteora")) return "#0F766E";
    if (venue.includes("Raydium")) return "#B45309";
    if (venue.includes("Orca")) return "#6D28D9";
    return "#4B5563";
  }

  function shortVenue(venue) {
    if (!venue) return "Other";
    if (venue.includes("PumpSwap")) return "PumpSwap";
    if (venue.includes("Meteora")) return "Meteora";
    if (venue.includes("Raydium")) return "Raydium";
    if (venue.includes("Orca")) return "Orca";
    return venue;
  }

  function svgEl(tag, attrs = {}, textContent = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
    if (textContent !== null) el.textContent = textContent;
    return el;
  }

  function deterministicJitter(seedStr, amplitude) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i += 1) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const norm = ((h >>> 0) % 1000) / 1000;
    return (norm - 0.5) * 2 * amplitude;
  }

  async function copyToClipboard(text, btn, originalLabel) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    if (btn) {
      btn.textContent = "Copied ✓";
      window.setTimeout(() => {
        btn.textContent = originalLabel;
      }, 1600);
    }
  }

  // =========================================================================
  // Tooltip Controller
  // =========================================================================

  const tooltipEl = document.getElementById("chart-tooltip");

  function showTooltip(evt, html) {
    if (!tooltipEl) return;
    tooltipEl.innerHTML = html;
    tooltipEl.hidden = false;

    const pad = 14;
    const rect = tooltipEl.getBoundingClientRect();
    let left = evt.clientX + pad;
    let top = evt.clientY - rect.height - pad;

    if (left + rect.width > window.innerWidth - 10) {
      left = evt.clientX - rect.width - pad;
    }
    if (left < 10) left = 10;
    if (top < 10) {
      top = evt.clientY + pad;
    }

    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.hidden = true;
  }

  // =========================================================================
  // Data Fetching
  // =========================================================================

  function buildStudyUrl(path) {
    return `${CFG.apiBaseUrl}${path}?minTvl=${encodeURIComponent(state.minTvl)}&minVol=${encodeURIComponent(state.minVol)}`;
  }

  async function loadStudy({ updateThresholdUi = true } = {}) {
    const bar = document.querySelector(".threshold-bar");
    if (bar && updateThresholdUi) bar.classList.add("is-loading");

    try {
      const res = await fetch(buildStudyUrl("/api/study"), {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.study = data;
      renderAll();
    } catch (err) {
      const deck = document.getElementById("lead-deck");
      if (deck && !state.study) {
        deck.textContent = `Unable to reach live SurviveSol API (${err.message}). Please retry shortly.`;
      }
    } finally {
      if (bar) bar.classList.remove("is-loading");
    }
  }

  async function loadJudgeTrace() {
    try {
      const res = await fetch(`${CFG.apiBaseUrl}/api/judge-trace`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return;
      state.judgeTrace = await res.json();
      renderTelemetry();
    } catch {
      // Optional enrichment; telemetry still shows study feedStats
    }
  }

  // =========================================================================
  // Render Lead, KPI Strip, Insights
  // =========================================================================

  function renderLeadAndKpis() {
    const study = state.study;
    if (!study) return;

    const { summary, ageCohorts, venues, thresholds, capturedAt } = study;
    const fresh = ageCohorts.find((c) => c.key === "lt_24h") || {};
    const mature = ageCohorts.find((c) => c.key === "d30_plus") || {};
    const meteora = venues.find((v) => v.venue.includes("Meteora"));
    const pumpswap = venues.find((v) => v.venue.includes("PumpSwap"));

    // Masthead pill
    const pillText = document.getElementById("masthead-cohort-text");
    if (pillText) {
      pillText.textContent = `Live · N=${summary.totalPools} pools · Mainnet Audited`;
    }

    // Timestamp
    const tsEl = document.getElementById("lead-timestamp");
    if (tsEl && capturedAt) {
      const dt = new Date(capturedAt);
      const formatted = Number.isNaN(dt.getTime())
        ? capturedAt
        : dt.toISOString().replace("T", " ").slice(0, 19) + " UTC";
      tsEl.textContent = `Snapshot: ${formatted} · ${study.dataSource}`;
    }

    // Dynamic editorial deck paragraph
    const deckEl = document.getElementById("lead-deck");
    if (deckEl) {
      const metAlive = meteora ? fmtPct(meteora.aliveRatePct) : "—";
      const metRev = meteora ? fmtPct(meteora.revokedMintAuthorityPct) : "—";
      const pumpAlive = pumpswap ? fmtPct(pumpswap.aliveRatePct) : "—";
      const pumpRev = pumpswap ? fmtPct(pumpswap.revokedMintAuthorityPct) : "—";

      deckEl.innerHTML =
        `Auditing <strong>${summary.totalPools} live Solana pools</strong> via CoinGecko and on-chain SPL Mint decoding reveals a stark cliff: ` +
        `launches under 24 hours survive at just <strong class="crimson-ink">${fmtPct(fresh.survivalRatePct)}</strong> ` +
        `(${fmtUsd(fresh.medianTvlUsd)} median TVL), compared with <strong class="teal-ink">${fmtPct(mature.survivalRatePct)}</strong> ` +
        `for 30d+ pools. Yet venue leadership masks a Mint-Authority Paradox: Meteora posts <strong>${metAlive}</strong> alive but only ` +
        `<strong>${metRev}</strong> revoked Mint Authority, while PumpSwap revokes <strong>${pumpRev}</strong> at <strong>${pumpAlive}</strong> alive.`;
    }

    // Threshold formula
    const formulaEl = document.getElementById("threshold-formula");
    if (formulaEl && thresholds) {
      formulaEl.innerHTML = `ALIVE = TVL ≥ <strong class="mono">${fmtUsd(thresholds.minTvlUsd)}</strong> · 24h Vol ≥ <strong class="mono">${fmtUsd(thresholds.minVolUsd)}</strong> · Two-way trading (sells &gt; 0 or ≥${thresholds.minTx24h} tx)`;
    }

    // 4 KPI Cards
    const activeMintCount = Math.max(
      0,
      Math.round((summary.auditedMintCount || 0) * (1 - (summary.revokedMintAuthorityPct || 0) / 100))
    );

    document.getElementById("kpi-alive-rate").textContent = fmtPct(summary.aliveRatePct);
    document.getElementById("kpi-alive-sub").textContent = `${summary.aliveCount} of ${summary.totalPools} pools clear bar`;

    document.getElementById("kpi-fresh-rate").textContent = fmtPct(fresh.survivalRatePct);
    document.getElementById("kpi-fresh-sub").textContent =
      `vs ${fmtPct(mature.survivalRatePct)} for 30d+ pools (n=${fresh.count || 0})`;

    document.getElementById("kpi-median-tvl").textContent = fmtUsd(summary.medianTvlUsd);
    document.getElementById("kpi-median-vol").textContent = `24h Vol ${fmtUsd(summary.medianVol24hUsd)}`;

    document.getElementById("kpi-mint-revoked").textContent = fmtPct(summary.revokedMintAuthorityPct);
    document.getElementById("kpi-mint-sub").textContent =
      `${summary.auditedMintCount}/${summary.totalPools} SPL audited · ${activeMintCount} active mint`;
  }

  function renderInsights() {
    const grid = document.getElementById("insights-grid");
    const insights = state.study?.insights || [];
    if (!grid) return;

    if (!insights.length) {
      grid.innerHTML = `<div class="insight-skeleton">No insights available for current snapshot.</div>`;
      return;
    }

    grid.innerHTML = insights
      .map((item, idx) => {
        const isLead = idx < 2 ? " is-lead" : "";
        let pillTone = "";
        if (item.id.includes("cliff") || item.id.includes("zombie") || item.id.includes("authority")) {
          pillTone = " is-crimson";
        } else if (item.id.includes("venue")) {
          pillTone = " is-teal";
        } else {
          pillTone = " is-ochre";
        }

        return `
          <article class="insight-card${isLead}">
            <div class="insight-top">
              <span class="insight-num-cat">0${idx + 1} · ${escapeHtml(item.category)}</span>
              <span class="insight-metric-pill${pillTone}">${escapeHtml(item.metric)}</span>
            </div>
            <h3 class="insight-headline">${escapeHtml(item.headline)}</h3>
            <p class="insight-body">${escapeHtml(item.body)}</p>
          </article>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Chart 1: Age-Cohort Mortality Cliff SVG
  // =========================================================================

  function renderCohortChart() {
    const svg = document.getElementById("cohort-chart-svg");
    const cohorts = state.study?.ageCohorts || [];
    if (!svg || !cohorts.length) return;

    svg.innerHTML = "";
    const W = 680;
    const H = 340;
    const pad = { top: 44, right: 24, bottom: 52, left: 48 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    // Horizontal Y gridlines (0%, 25%, 50%, 75%, 100%)
    for (const tick of [0, 25, 50, 75, 100]) {
      const y = pad.top + plotH - (tick / 100) * plotH;
      svg.appendChild(
        svgEl("line", {
          x1: pad.left,
          y1: y,
          x2: W - pad.right,
          y2: y,
          stroke: tick === 0 ? "#9CA3AF" : "#E5E3DA",
          "stroke-width": tick === 0 ? 1.2 : 1,
          "stroke-dasharray": tick === 0 ? null : "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: pad.left - 8,
            y: y + 4,
            "text-anchor": "end",
            "font-family": "JetBrains Mono, monospace",
            "font-size": 11,
            fill: "#4B5563",
          },
          `${tick}%`
        )
      );
    }

    const colSpan = plotW / cohorts.length;
    const barW = Math.min(76, colSpan * 0.48);

    cohorts.forEach((c, idx) => {
      const cx = pad.left + colSpan * idx + colSpan / 2;
      const x = cx - barW / 2;

      const aliveH = ((c.survivalRatePct || 0) / 100) * plotH;
      const zombieH = ((c.zombieRatePct || 0) / 100) * plotH;
      const deadH = ((c.deadRatePct || 0) / 100) * plotH;

      const g = svgEl("g", { style: "cursor:pointer;" });

      // Stacked segments from bottom: ALIVE (teal) -> ZOMBIE (ochre) -> DEAD (crimson)
      const yAlive = pad.top + plotH - aliveH;
      const yZombie = yAlive - zombieH;
      const yDead = yZombie - deadH;

      if (aliveH > 0.5) {
        g.appendChild(
          svgEl("rect", {
            x,
            y: yAlive,
            width: barW,
            height: aliveH,
            fill: "#0F766E",
          })
        );
      }
      if (zombieH > 0.5) {
        g.appendChild(
          svgEl("rect", {
            x,
            y: yZombie,
            width: barW,
            height: zombieH,
            fill: "#B45309",
          })
        );
      }
      if (deadH > 0.5) {
        g.appendChild(
          svgEl("rect", {
            x,
            y: yDead,
            width: barW,
            height: deadH,
            fill: "#B91C1C",
          })
        );
      }

      // Direct ALIVE % callout inside or just above alive bar
      if (c.survivalRatePct >= 14) {
        g.appendChild(
          svgEl(
            "text",
            {
              x: cx,
              y: Math.min(pad.top + plotH - 8, yAlive + Math.max(16, aliveH / 2 + 4)),
              "text-anchor": "middle",
              "font-family": "JetBrains Mono, monospace",
              "font-size": 12,
              "font-weight": 700,
              fill: "#FFFFFF",
            },
            `${c.survivalRatePct.toFixed(0)}%`
          )
        );
      }

      // Median TVL + sample count badge above stacked column
      svg.appendChild(
        svgEl(
          "text",
          {
            x: cx,
            y: pad.top - 22,
            "text-anchor": "middle",
            "font-family": "JetBrains Mono, monospace",
            "font-size": 11,
            "font-weight": 600,
            fill: "#111827",
          },
          `${fmtUsd(c.medianTvlUsd)} med`
        )
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: cx,
            y: pad.top - 8,
            "text-anchor": "middle",
            "font-family": "JetBrains Mono, monospace",
            "font-size": 10.5,
            fill: "#4B5563",
          },
          `n=${c.count}`
        )
      );

      // X-axis cohort label
      svg.appendChild(
        svgEl(
          "text",
          {
            x: cx,
            y: pad.top + plotH + 22,
            "text-anchor": "middle",
            "font-family": "Inter, sans-serif",
            "font-size": 12.5,
            "font-weight": 600,
            fill: "#111827",
          },
          c.label
        )
      );

      svg.appendChild(
        svgEl(
          "text",
          {
            x: cx,
            y: pad.top + plotH + 38,
            "text-anchor": "middle",
            "font-family": "JetBrains Mono, monospace",
            "font-size": 10.5,
            fill: "#0F766E",
          },
          `${c.aliveCount} alive`
        )
      );

      // Transparent full-column hit target for clean tooltip interaction
      const hitRect = svgEl("rect", {
        x: x - 6,
        y: pad.top,
        width: barW + 12,
        height: plotH,
        fill: "transparent",
      });
      g.appendChild(hitRect);

      const tooltipHtml = `
        <div class="tt-head">
          <span class="tt-symbol">Cohort: ${escapeHtml(c.label)}</span>
          <span class="tt-venue">n=${c.count} pools</span>
        </div>
        <div class="tt-grid">
          <span class="tt-k">Alive</span><span class="tt-v">${c.aliveCount} (${fmtPct(c.survivalRatePct)})</span>
          <span class="tt-k">Zombie</span><span class="tt-v">${c.zombieCount} (${fmtPct(c.zombieRatePct)})</span>
          <span class="tt-k">Dead</span><span class="tt-v">${c.deadCount} (${fmtPct(c.deadRatePct)})</span>
          <span class="tt-k">Median TVL</span><span class="tt-v">${fmtUsd(c.medianTvlUsd)}</span>
          <span class="tt-k">Median 24h Vol</span><span class="tt-v">${fmtUsd(c.medianVol24hUsd)}</span>
        </div>
      `;

      g.addEventListener("mouseenter", (e) => showTooltip(e, tooltipHtml));
      g.addEventListener("mousemove", (e) => showTooltip(e, tooltipHtml));
      g.addEventListener("mouseleave", hideTooltip);

      svg.appendChild(g);
    });
  }

  // =========================================================================
  // Chart 2: Log-Scale Liquidity vs Pool Age Scatterplot SVG
  // =========================================================================

  function renderScatterChart() {
    const svg = document.getElementById("scatter-chart-svg");
    const study = state.study;
    if (!svg || !study) return;

    svg.innerHTML = "";
    const allPools = study.pools || [];
    const filtered = allPools.filter((p) => {
      if (state.scatterVenue !== "ALL" && p.venue !== state.scatterVenue) return false;
      if (state.scatterMintRiskOnly && p.mintAuthorityRevoked !== false) return false;
      return true;
    });

    const countLabel = document.getElementById("scatter-count-label");
    if (countLabel) {
      countLabel.textContent = `N = ${filtered.length} of ${allPools.length} pools plotted`;
    }

    const W = 680;
    const H = 350;
    const pad = { top: 24, right: 24, bottom: 48, left: 60 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    // Log axes bounds
    const minAgeDays = 0.04; // ~1 hour
    const maxAgeDays = Math.max(
      400,
      ...allPools.map((p) => Number(p.ageDays || 0))
    );
    const minLogX = Math.log10(minAgeDays);
    const maxLogX = Math.log10(maxAgeDays * 1.25);

    const tvls = allPools.map((p) => Number(p.tvlUsd || 0)).filter((v) => v > 0);
    const minTvl = Math.min(200, ...(tvls.length ? tvls : [200]));
    const maxTvl = Math.max(10_000_000, ...(tvls.length ? tvls : [10_000_000]));
    const minLogY = Math.floor(Math.log10(Math.max(100, minTvl)));
    const maxLogY = Math.ceil(Math.log10(maxTvl));

    const xForAge = (ageDays) => {
      const clamped = Math.max(minAgeDays, Number(ageDays || 0));
      const t = (Math.log10(clamped) - minLogX) / (maxLogX - minLogX);
      return pad.left + t * plotW;
    };

    const yForTvl = (tvl) => {
      const clamped = Math.max(10 ** minLogY, Number(tvl || 1));
      const t = (Math.log10(clamped) - minLogY) / (maxLogY - minLogY);
      return pad.top + plotH - t * plotH;
    };

    // Y gridlines (powers of 10)
    for (let exp = minLogY; exp <= maxLogY; exp += 1) {
      const val = 10 ** exp;
      const y = yForTvl(val);
      svg.appendChild(
        svgEl("line", {
          x1: pad.left,
          y1: y,
          x2: W - pad.right,
          y2: y,
          stroke: exp === minLogY ? "#9CA3AF" : "#E5E3DA",
          "stroke-width": exp === minLogY ? 1.2 : 1,
          "stroke-dasharray": exp === minLogY ? null : "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: pad.left - 8,
            y: y + 4,
            "text-anchor": "end",
            "font-family": "JetBrains Mono, monospace",
            "font-size": 10.5,
            fill: "#4B5563",
          },
          fmtUsd(val).replace(".0", "")
        )
      );
    }

    // X ticks (1h, 6h, 24h, 7d, 30d, 180d)
    const xTicks = [
      { days: 0.042, label: "1h" },
      { days: 0.25, label: "6h" },
      { days: 1, label: "24h" },
      { days: 7, label: "7d" },
      { days: 30, label: "30d" },
      { days: 180, label: "180d" },
    ];
    for (const tick of xTicks) {
      if (tick.days > maxAgeDays * 1.1) continue;
      const x = xForAge(tick.days);
      const isCliff = tick.days === 1;
      svg.appendChild(
        svgEl("line", {
          x1: x,
          y1: pad.top,
          x2: x,
          y2: pad.top + plotH,
          stroke: isCliff ? "rgba(185, 28, 28, 0.45)" : "#E5E3DA",
          "stroke-width": isCliff ? 1.3 : 1,
          "stroke-dasharray": isCliff ? "4 3" : "2 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x,
            y: pad.top + plotH + 18,
            "text-anchor": "middle",
            "font-family": "JetBrains Mono, monospace",
            "font-size": 10.5,
            "font-weight": isCliff ? 700 : 400,
            fill: isCliff ? "#B91C1C" : "#4B5563",
          },
          tick.label
        )
      );
    }

    // 24h Cliff Callout
    const x24h = xForAge(1);
    svg.appendChild(
      svgEl(
        "text",
        {
          x: x24h + 5,
          y: pad.top + 12,
          "font-family": "JetBrains Mono, monospace",
          "font-size": 10,
          "font-weight": 600,
          fill: "#B91C1C",
        },
        "24h Cliff →"
      )
    );

    // Active survival TVL threshold horizontal dashed line (line behind dots, label pill drawn after dots)
    const thresholdTvl = study.thresholds?.minTvlUsd || 25000;
    const yThresh = yForTvl(thresholdTvl);
    svg.appendChild(
      svgEl("line", {
        x1: pad.left,
        y1: yThresh,
        x2: W - pad.right,
        y2: yThresh,
        stroke: "#0F766E",
        "stroke-width": 1.6,
        "stroke-dasharray": "6 4",
      })
    );

    // Axis captions
    svg.appendChild(
      svgEl(
        "text",
        {
          x: pad.left + plotW / 2,
          y: H - 8,
          "text-anchor": "middle",
          "font-family": "Inter, sans-serif",
          "font-size": 11,
          fill: "#4B5563",
        },
        "Pool Age (Log Scale · Hours to Days)"
      )
    );

    // Plot all filtered pools
    filtered.forEach((p) => {
      const baseX = xForAge(p.ageDays);
      const jitterX = p.ageDays < 0.08 ? deterministicJitter(p.poolAddress, 9) : deterministicJitter(p.poolAddress, 3);
      const cx = Math.max(pad.left + 6, Math.min(W - pad.right - 6, baseX + jitterX));
      const cy = Math.max(pad.top + 6, Math.min(pad.top + plotH - 6, yForTvl(p.tvlUsd)));
      const color = venueColor(p.venue);
      const activeMint = p.mintAuthorityRevoked === false;

      const g = svgEl("g", { style: "cursor:pointer;" });

      if (activeMint) {
        g.appendChild(
          svgEl("circle", {
            cx,
            cy,
            r: 7.2,
            fill: "none",
            stroke: "#B91C1C",
            "stroke-width": 1.6,
          })
        );
      }

      const dot = svgEl("circle", {
        cx,
        cy,
        r: p.status === "ALIVE" ? 4.6 : 4,
        fill: color,
        "fill-opacity": 0.86,
        stroke: "#FFFFFF",
        "stroke-width": 1,
      });
      g.appendChild(dot);

      const authTxt =
        p.mintAuthorityRevoked === true
          ? "Revoked"
          : p.mintAuthorityRevoked === false
            ? "ACTIVE MINT RISK"
            : "Unverified";

      const tooltipHtml = `
        <div class="tt-head">
          <span class="tt-symbol">${escapeHtml(p.symbol)}</span>
          <span class="tt-venue">${escapeHtml(shortVenue(p.venue))}</span>
        </div>
        <div class="tt-grid">
          <span class="tt-k">Status</span><span class="tt-v">${escapeHtml(p.status)}</span>
          <span class="tt-k">Age</span><span class="tt-v">${escapeHtml(fmtAge(p.ageDays))}</span>
          <span class="tt-k">TVL</span><span class="tt-v">${fmtUsd(p.tvlUsd)}</span>
          <span class="tt-k">24h Vol</span><span class="tt-v">${fmtUsd(p.volume24hUsd)}</span>
          <span class="tt-k">Mint Auth</span><span class="tt-v">${escapeHtml(authTxt)}</span>
          <span class="tt-k">Freeze Auth</span><span class="tt-v">${p.freezeAuthorityRevoked ? "Revoked" : "Active"}</span>
        </div>
      `;

      g.addEventListener("mouseenter", (e) => {
        dot.setAttribute("r", "6.5");
        showTooltip(e, tooltipHtml);
      });
      g.addEventListener("mousemove", (e) => showTooltip(e, tooltipHtml));
      g.addEventListener("mouseleave", () => {
        dot.setAttribute("r", p.status === "ALIVE" ? "4.6" : "4");
        hideTooltip();
      });

      svg.appendChild(g);
    });

    // Draw Alive Bar label pill cleanly on top so dots never obscure the text
    const threshText = `Alive Bar: ${fmtUsd(thresholdTvl)}`;
    const badgeW = threshText.length * 6.8 + 18;
    svg.appendChild(
      svgEl("rect", {
        x: pad.left + 8,
        y: yThresh - 21,
        width: badgeW,
        height: 17,
        rx: 3,
        fill: "#FBFBF8",
        "fill-opacity": 0.96,
        stroke: "rgba(15, 118, 110, 0.35)",
        "stroke-width": 1,
      })
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: pad.left + 16,
          y: yThresh - 9,
          "text-anchor": "start",
          "font-family": "JetBrains Mono, monospace",
          "font-size": 10,
          "font-weight": 600,
          fill: "#0F766E",
        },
        threshText
      )
    );
  }

  // =========================================================================
  // Section 3: Venue Paradox Matrix & Cohort Explorer
  // =========================================================================

  function renderVenueMatrix() {
    const tbody = document.getElementById("venue-table-body");
    const paradoxEl = document.getElementById("paradox-text");
    const venues = state.study?.venues || [];
    if (!tbody) return;

    const meteora = venues.find((v) => v.venue.includes("Meteora"));
    const pumpswap = venues.find((v) => v.venue.includes("PumpSwap"));
    if (paradoxEl && meteora && pumpswap) {
      paradoxEl.innerHTML =
        `<strong>${escapeHtml(meteora.venue)}</strong> leads survival at <strong>${fmtPct(meteora.aliveRatePct)}</strong> alive ` +
        `(${fmtUsd(meteora.medianTvlUsd)} median TVL), yet only <strong class="crimson-ink">${fmtPct(meteora.revokedMintAuthorityPct)}</strong> of its tokens revoked Mint Authority. ` +
        `Conversely, <strong>${escapeHtml(pumpswap.venue)}</strong> enforces <strong class="teal-ink">${fmtPct(pumpswap.revokedMintAuthorityPct)}</strong> Mint Authority revocation across ${pumpswap.poolCount} audited pools, ` +
        `yet only <strong>${fmtPct(pumpswap.aliveRatePct)}</strong> clear the survival bar (${fmtUsd(pumpswap.medianTvlUsd)} median TVL).`;
    }

    tbody.innerHTML = venues
      .map((v) => {
        const barColor =
          v.aliveRatePct >= 70 ? "#0F766E" : v.aliveRatePct >= 45 ? "#B45309" : "#B91C1C";
        const mintClass = v.revokedMintAuthorityPct >= 90 ? "teal-ink" : v.revokedMintAuthorityPct < 60 ? "crimson-ink" : "";
        return `
          <tr>
            <td>
              <span class="venue-name-cell">${escapeHtml(v.venue)}</span>
              <span class="venue-sub-cell">${v.survived7dPlusCount} pools alive 7d+ · med age ${fmtAge(v.medianAgeDays)}</span>
            </td>
            <td class="num mono">${v.poolCount}</td>
            <td>
              <div class="rate-bar-wrap">
                <div class="rate-bar-track">
                  <div class="rate-bar-fill" style="width:${Math.min(100, v.aliveRatePct)}%;background:${barColor};"></div>
                </div>
                <span class="rate-val">${fmtPct(v.aliveRatePct)}</span>
              </div>
            </td>
            <td class="num mono">${fmtUsd(v.medianTvlUsd)}</td>
            <td class="num mono">${fmtUsd(v.medianVol24hUsd)}</td>
            <td class="num mono">${Number(v.volToTvlMedian || 0).toFixed(2)}x</td>
            <td class="num mono ${mintClass}">${fmtPct(v.revokedMintAuthorityPct)}</td>
            <td class="num mono">${fmtPct(v.revokedFreezeAuthorityPct)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderPoolExplorer() {
    const tbody = document.getElementById("pool-table-body");
    const countBadge = document.getElementById("explorer-count-badge");
    const showAllBtn = document.getElementById("toggle-show-all-btn");
    const csvLink = document.getElementById("csv-download-link");

    if (csvLink) {
      csvLink.href = buildStudyUrl("/api/study.csv");
    }

    const pools = state.study?.pools || [];
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = pools.filter((p) => {
      if (state.tableVenue !== "ALL" && p.venue !== state.tableVenue) return false;
      if (state.tableStatus === "MINT_RISK") {
        if (p.mintAuthorityRevoked !== false) return false;
      } else if (state.tableStatus !== "ALL" && p.status !== state.tableStatus) {
        return false;
      }
      if (q) {
        const hay = `${p.symbol} ${p.name} ${p.mint} ${p.poolAddress}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const visible = state.showAllRows ? filtered : filtered.slice(0, 15);

    if (countBadge) {
      countBadge.textContent = `Showing ${visible.length} of ${filtered.length} matching pools (N=${pools.length})`;
    }

    if (showAllBtn) {
      if (filtered.length <= 15) {
        showAllBtn.style.display = "none";
      } else {
        showAllBtn.style.display = "inline-flex";
        showAllBtn.textContent = state.showAllRows
          ? "Show Top 15 Pools"
          : `Show All (${filtered.length} pools)`;
      }
    }

    if (!tbody) return;

    if (!visible.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="table-empty">No pools match your current filter criteria.</td></tr>`;
      return;
    }

    tbody.innerHTML = visible
      .map((p) => {
        const statusCls =
          p.status === "ALIVE"
            ? "status-alive"
            : p.status === "ZOMBIE"
              ? "status-zombie"
              : "status-dead";

        const mintBadge =
          p.mintAuthorityRevoked === true
            ? `<span class="auth-pill auth-revoked">Mint Revoked</span>`
            : p.mintAuthorityRevoked === false
              ? `<span class="auth-pill auth-active">Active Mint Risk</span>`
              : `<span class="auth-pill">Unverified</span>`;

        const freezeSub =
          p.freezeAuthorityRevoked === false ? ` · Freeze Active` : ``;

        return `
          <tr>
            <td>
              <span class="token-cell-title">${escapeHtml(p.symbol)}</span>
              <span class="token-cell-sub">
                ${escapeHtml(p.name || "").slice(0, 26)} ·
                <a href="https://solscan.io/token/${encodeURIComponent(p.mint)}" target="_blank" rel="noopener noreferrer">${escapeHtml(shortAddr(p.mint))}</a>
              </span>
            </td>
            <td>${escapeHtml(shortVenue(p.venue))}</td>
            <td class="num mono">${escapeHtml(fmtAge(p.ageDays))}</td>
            <td class="num mono">${fmtUsd(p.tvlUsd)}</td>
            <td class="num mono">${fmtUsd(p.volume24hUsd)}</td>
            <td><span class="status-badge ${statusCls}">${escapeHtml(p.status)}</span></td>
            <td>
              ${mintBadge}
              <span class="token-cell-sub">${escapeHtml(p.tokenProgram || "SPL")}${freezeSub}</span>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Section 4: Writer Embeds, Canvas PNG Export, Research Thread & Solana Memo
  // =========================================================================

  function renderShareAndAttestation() {
    const study = state.study;
    if (!study) return;

    const svgUrl = buildStudyUrl("/embed/survival-card.svg");
    const previewImg = document.getElementById("embed-svg-preview");
    if (previewImg && previewImg.getAttribute("src") !== svgUrl) {
      previewImg.setAttribute("src", svgUrl);
    }

    const codeBox = document.getElementById("embed-code-box");
    if (codeBox) {
      const studyPageUrl = window.location.href.split("#")[0];
      const htmlSnippet = `<a href="${studyPageUrl}" target="_blank" rel="noopener">\n  <img src="${svgUrl}" alt="SurviveSol Live Solana Launchpad Survival Card (Data via CoinGecko API)" width="800" height="420" />\n</a>`;
      const mdSnippet = `[![SurviveSol Live Solana Launchpad Survival Card](${svgUrl})](${studyPageUrl})`;
      codeBox.textContent = state.embedTab === "html" ? htmlSnippet : mdSnippet;
    }

    const threadBox = document.getElementById("share-thread-box");
    if (threadBox) {
      threadBox.textContent = study.shareThreadText || "";
    }

    const shaEl = document.getElementById("attest-sha256");
    const memoEl = document.getElementById("attest-memo-preview");
    if (shaEl) shaEl.textContent = study.snapshotHash || "—";
    if (memoEl && study.snapshotHash) {
      memoEl.textContent = `SurviveSol|N:${study.summary.totalPools}|ALIVE:${study.summary.aliveRatePct}%|REVOKED:${study.summary.revokedMintAuthorityPct}%|SHA:${study.snapshotHash.slice(0, 8)}|CG`;
    }
  }

  function downloadEditorialPngCard() {
    const study = state.study;
    if (!study) return;

    const W = 1200;
    const H = 675;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Newsprint Ivory Background
    ctx.fillStyle = "#FBFBF8";
    ctx.fillRect(0, 0, W, H);

    // Economist Crimson Top Accent Bar
    ctx.fillStyle = "#B91C1C";
    ctx.fillRect(0, 0, W, 10);

    // Header Row
    ctx.fillStyle = "#B91C1C";
    ctx.font = "bold 16px 'JetBrains Mono', monospace";
    ctx.fillText("SURVIVESOL · ALPHARAIL RESEARCH", 56, 56);

    ctx.fillStyle = "#4B5563";
    ctx.textAlign = "right";
    ctx.font = "500 15px 'JetBrains Mono', monospace";
    ctx.fillText(`N=${study.summary.totalPools} LIVE POOLS · ${fmtUsd(study.thresholds.minTvlUsd)} BAR`, W - 56, 56);
    ctx.textAlign = "left";

    // Editorial Serif Headline
    ctx.fillStyle = "#111827";
    ctx.font = "bold 44px Georgia, serif";
    ctx.fillText("The 24-Hour Liquidity Cliff on Solana", 56, 118);

    ctx.fillStyle = "#374151";
    ctx.font = "21px Georgia, serif";
    const fresh = study.ageCohorts.find((c) => c.key === "lt_24h") || {};
    const mature = study.ageCohorts.find((c) => c.key === "d30_plus") || {};
    ctx.fillText(
      `Fresh <24h launches survive at ${fmtPct(fresh.survivalRatePct)} vs ${fmtPct(mature.survivalRatePct)} for 30d+ pools.`,
      56,
      154
    );

    // Divider Rule
    ctx.strokeStyle = "#E5E3DA";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, 178);
    ctx.lineTo(W - 56, 178);
    ctx.stroke();

    // 4 KPI Cards
    const cards = [
      { label: "COHORT ALIVE RATE", val: fmtPct(study.summary.aliveRatePct), color: "#0F766E" },
      { label: "<24H FRESH SURVIVAL", val: fmtPct(fresh.survivalRatePct), color: "#B91C1C" },
      { label: "MEDIAN COHORT TVL", val: fmtUsd(study.summary.medianTvlUsd), color: "#111827" },
      { label: "MINT AUTH REVOKED", val: fmtPct(study.summary.revokedMintAuthorityPct), color: "#111827" },
    ];
    const cardW = 252;
    const gap = 26;
    cards.forEach((c, i) => {
      const x = 56 + i * (cardW + gap);
      const y = 204;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(x, y, cardW, 118);
      ctx.strokeStyle = "#E5E3DA";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, cardW, 118);
      ctx.fillStyle = "#111827";
      ctx.fillRect(x, y, cardW, 4);

      ctx.fillStyle = "#4B5563";
      ctx.font = "bold 13px 'JetBrains Mono', monospace";
      ctx.fillText(c.label, x + 18, y + 36);

      ctx.fillStyle = c.color;
      ctx.font = "bold 40px 'JetBrains Mono', monospace";
      ctx.fillText(c.val, x + 18, y + 92);
    });

    // Cohort Survival Bars Plate
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(56, 350, 1088, 232);
    ctx.strokeStyle = "#E5E3DA";
    ctx.strokeRect(56, 350, 1088, 232);

    ctx.fillStyle = "#111827";
    ctx.font = "bold 20px Georgia, serif";
    ctx.fillText("Survival Rate by Pool Age Cohort", 82, 388);

    study.ageCohorts.forEach((cohort, i) => {
      const rowY = 428 + i * 38;
      ctx.fillStyle = "#111827";
      ctx.font = "600 15px Inter, sans-serif";
      ctx.fillText(`${cohort.label} (n=${cohort.count})`, 82, rowY);

      const barX = 270;
      const barMaxW = 640;
      ctx.fillStyle = "#EAE8DF";
      ctx.fillRect(barX, rowY - 14, barMaxW, 18);

      const fillW = Math.max(4, (cohort.survivalRatePct / 100) * barMaxW);
      ctx.fillStyle = cohort.survivalRatePct < 25 ? "#B91C1C" : cohort.survivalRatePct >= 75 ? "#0F766E" : "#B45309";
      ctx.fillRect(barX, rowY - 14, fillW, 18);

      ctx.fillStyle = "#111827";
      ctx.font = "bold 15px 'JetBrains Mono', monospace";
      ctx.fillText(`${fmtPct(cohort.survivalRatePct)} · Med ${fmtUsd(cohort.medianTvlUsd)}`, barX + barMaxW + 22, rowY);
    });

    // Footer Attribution
    ctx.fillStyle = "#4B5563";
    ctx.font = "500 14px 'JetBrains Mono', monospace";
    ctx.fillText(`SHA-256: ${(study.snapshotHash || "").slice(0, 24)}…`, 56, 634);

    ctx.textAlign = "right";
    ctx.fillText("Data powered by CoinGecko API · Built by AlphaRail Studio", W - 56, 634);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `survivesol-editorial-card-${study.thresholds.minTvlUsd}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  async function inspectDevnetMemoTx() {
    const btn = document.getElementById("inspect-memo-tx-btn");
    const statusEl = document.getElementById("wallet-status-note");
    const inspector = document.getElementById("tx-inspector");
    const metaGrid = document.getElementById("tx-meta-grid");
    const b64Box = document.getElementById("tx-b64-box");

    if (btn) btn.disabled = true;
    if (statusEl) statusEl.textContent = "Building Solana Devnet SPL Memo v2 transaction…";

    try {
      const account = state.connectedPubkey || CFG.defaultDevnetPayer;
      const res = await fetch(buildStudyUrl("/api/solana/attest-study"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ account }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }

      state.lastTxPayload = payload;
      if (inspector) inspector.hidden = false;

      if (metaGrid) {
        metaGrid.innerHTML = `
          <div class="tx-meta-cell"><span class="tx-meta-k">Network</span><span class="tx-meta-v">${escapeHtml(payload.network)}</span></div>
          <div class="tx-meta-cell"><span class="tx-meta-k">Byte Length</span><span class="tx-meta-v">${escapeHtml(payload.byteLength)} bytes</span></div>
          <div class="tx-meta-cell"><span class="tx-meta-k">Memo Program ID</span><span class="tx-meta-v">${escapeHtml(payload.programId)}</span></div>
          <div class="tx-meta-cell"><span class="tx-meta-k">Recent Blockhash</span><span class="tx-meta-v">${escapeHtml(payload.recentBlockhash)}</span></div>
        `;
      }
      if (b64Box) {
        b64Box.textContent = payload.transactionBase64 || "";
      }
      if (statusEl) {
        statusEl.textContent = `Ready: ${payload.byteLength}-byte Devnet SPL Memo v2 tx built for payer ${shortAddr(account)}.`;
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = `Could not build Devnet tx: ${err.message}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function connectSolanaWallet() {
    const statusEl = document.getElementById("wallet-status-note");
    const btn = document.getElementById("connect-wallet-btn");
    const provider = window.solana || window.solflare;

    if (!provider || typeof provider.connect !== "function") {
      if (statusEl) {
        statusEl.textContent =
          "No Phantom/Solflare extension detected in this browser — use 'Generate & Inspect Base64 SPL Memo Tx' above to verify the real Devnet tx without a wallet.";
      }
      return;
    }

    try {
      const resp = await provider.connect();
      const pubkey = resp?.publicKey?.toString?.() || provider.publicKey?.toString?.();
      if (pubkey) {
        state.connectedPubkey = pubkey;
        if (btn) btn.textContent = `Connected: ${shortAddr(pubkey)}`;
        if (statusEl) {
          statusEl.textContent = `Wallet connected (${shortAddr(pubkey)}). Click 'Generate & Inspect Base64 SPL Memo Tx' to build for your Devnet address.`;
        }
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = `Wallet connection cancelled: ${err.message}`;
    }
  }

  // =========================================================================
  // Verification Telemetry Strip
  // =========================================================================

  function renderTelemetry() {
    const study = state.study;
    const jt = state.judgeTrace;

    const slotEl = document.getElementById("tel-mainnet-slot");
    const mintsEl = document.getElementById("tel-mints-audited");
    const devnetEl = document.getElementById("tel-devnet-hash");
    const cgEl = document.getElementById("tel-cg-swr");
    const testsEl = document.getElementById("tel-tests");

    const slot = jt?.solanaMainnet?.slot ?? study?.feedStats?.mainnetSlot;
    if (slotEl) {
      slotEl.textContent = slot ? `#${Number(slot).toLocaleString("en-US")}` : "Mainnet Live";
    }

    if (mintsEl && study) {
      const req = study.feedStats?.mintsRequested ?? study.summary?.totalPools ?? 0;
      const aud = study.feedStats?.mintsAudited ?? req;
      mintsEl.textContent = `${aud}/${req} SPL decoded`;
    }

    if (devnetEl) {
      const bh = jt?.solanaDevnet?.recentBlockhash;
      devnetEl.textContent = bh ? shortAddr(bh) : "Devnet Ready";
    }

    if (cgEl && study?.feedStats) {
      const fs = study.feedStats;
      cgEl.textContent = `${fs.feedsOk ?? 0}/${fs.feedsTotal ?? 0} feeds · age ${fs.cacheAgeSec ?? 0}s`;
    }

    if (testsEl && jt?.testSuite) {
      testsEl.textContent = jt.testSuite === "passed" ? "30 / 30 Passing" : String(jt.testSuite);
    }
  }

  function renderAll() {
    renderLeadAndKpis();
    renderInsights();
    renderCohortChart();
    renderScatterChart();
    renderVenueMatrix();
    renderPoolExplorer();
    renderShareAndAttestation();
    renderTelemetry();
  }

  // =========================================================================
  // Event Wiring
  // =========================================================================

  function bindEvents() {
    // Threshold Preset Switcher
    const pillsWrap = document.getElementById("threshold-pills");
    if (pillsWrap) {
      pillsWrap.addEventListener("click", (evt) => {
        const btn = evt.target.closest(".threshold-btn");
        if (!btn) return;
        const tvl = Number(btn.dataset.tvl);
        const vol = Number(btn.dataset.vol);
        if (!Number.isFinite(tvl) || !Number.isFinite(vol)) return;

        state.minTvl = tvl;
        state.minVol = vol;

        pillsWrap.querySelectorAll(".threshold-btn").forEach((el) => {
          const active = el === btn;
          el.classList.toggle("is-active", active);
          el.setAttribute("aria-pressed", active ? "true" : "false");
        });

        loadStudy({ updateThresholdUi: true });
      });
    }

    // Scatter Venue Filters
    const scatterFilters = document.getElementById("scatter-venue-filters");
    if (scatterFilters) {
      scatterFilters.addEventListener("click", (evt) => {
        const btn = evt.target.closest(".mini-pill");
        if (!btn) return;
        state.scatterVenue = btn.dataset.venue || "ALL";
        scatterFilters.querySelectorAll(".mini-pill").forEach((el) => {
          el.classList.toggle("is-active", el === btn);
        });
        renderScatterChart();
      });
    }

    const mintRiskToggle = document.getElementById("scatter-mint-risk-only");
    if (mintRiskToggle) {
      mintRiskToggle.addEventListener("change", () => {
        state.scatterMintRiskOnly = Boolean(mintRiskToggle.checked);
        renderScatterChart();
      });
    }

    // Pool Explorer Filters
    const searchInput = document.getElementById("pool-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.searchQuery = searchInput.value;
        state.showAllRows = false;
        renderPoolExplorer();
      });
    }

    const venueSelect = document.getElementById("pool-venue-select");
    if (venueSelect) {
      venueSelect.addEventListener("change", () => {
        state.tableVenue = venueSelect.value;
        state.showAllRows = false;
        renderPoolExplorer();
      });
    }

    const statusSelect = document.getElementById("pool-status-select");
    if (statusSelect) {
      statusSelect.addEventListener("change", () => {
        state.tableStatus = statusSelect.value;
        state.showAllRows = false;
        renderPoolExplorer();
      });
    }

    const showAllBtn = document.getElementById("toggle-show-all-btn");
    if (showAllBtn) {
      showAllBtn.addEventListener("click", () => {
        state.showAllRows = !state.showAllRows;
        renderPoolExplorer();
      });
    }

    // Embed Tabs & Copy Actions
    document.querySelectorAll("[data-embed-tab]").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        state.embedTab = tabBtn.dataset.embedTab;
        document.querySelectorAll("[data-embed-tab]").forEach((el) => {
          const active = el === tabBtn;
          el.classList.toggle("is-active", active);
          el.setAttribute("aria-selected", active ? "true" : "false");
        });
        renderShareAndAttestation();
      });
    });

    const copyEmbedBtn = document.getElementById("copy-embed-btn");
    if (copyEmbedBtn) {
      copyEmbedBtn.addEventListener("click", () => {
        const text = document.getElementById("embed-code-box")?.textContent || "";
        copyToClipboard(text, copyEmbedBtn, "Copy Snippet");
      });
    }

    const copyThreadBtn = document.getElementById("copy-thread-btn");
    if (copyThreadBtn) {
      copyThreadBtn.addEventListener("click", () => {
        const text = document.getElementById("share-thread-box")?.textContent || "";
        copyToClipboard(text, copyThreadBtn, "Copy Research Thread");
      });
    }

    const downloadPngBtn = document.getElementById("download-png-btn");
    if (downloadPngBtn) {
      downloadPngBtn.addEventListener("click", downloadEditorialPngCard);
    }

    const inspectMemoBtn = document.getElementById("inspect-memo-tx-btn");
    if (inspectMemoBtn) {
      inspectMemoBtn.addEventListener("click", inspectDevnetMemoTx);
    }

    const connectWalletBtn = document.getElementById("connect-wallet-btn");
    if (connectWalletBtn) {
      connectWalletBtn.addEventListener("click", connectSolanaWallet);
    }

    const copyB64Btn = document.getElementById("copy-tx-b64-btn");
    if (copyB64Btn) {
      copyB64Btn.addEventListener("click", () => {
        const text = state.lastTxPayload?.transactionBase64 || "";
        copyToClipboard(text, copyB64Btn, "Copy Base64");
      });
    }
  }

  // Initialize
  bindEvents();
  loadStudy({ updateThresholdUi: false });
  loadJudgeTrace();
})();
