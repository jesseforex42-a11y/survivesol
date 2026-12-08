# SurviveSol — Live Solana Launchpad Survival Observatory & Editorial Data Story

> **The 24-Hour Liquidity Cliff: Which Solana Launchpads Actually Survive?**  
> An empirical, live-updating Solana data-journalism observatory and writer embed engine auditing a rolling multi-DEX cohort (`PumpSwap / Pump.fun`, `Meteora DLMM/DBC`, `Raydium CLMM/AMM`, `Orca Whirlpool`) via **CoinGecko On-Chain API** paired with live **Solana Mainnet SPL Token / Token-2022 Mint & Freeze Authority byte decoding**.

**Long Tail Solana Hackathon — Track 4: Analytics, Data & Media (CoinGecko × Superteam)**

---

## Judge-Ready Live Proof Table

| Deliverable | Live Proof Link / Verification |
|---|---|
| **Live Data-Journalism Observatory (GitHub Pages)** | https://jesseforex42-a11y.github.io/survivesol/ |
| **Live Auto-Updating Writer SVG Embed** | https://survivesol-api-814530091538.us-west1.run.app/embed/survival-card.svg |
| **Live Cloud Run API Health (`us-west1`)** | https://survivesol-api-814530091538.us-west1.run.app/health |
| **Live Judge Trace (CoinGecko + Mainnet SPL + Devnet)** | https://survivesol-api-814530091538.us-west1.run.app/api/judge-trace |
| **Live Full Cohort Study JSON (`?minTvl=25000`)** | https://survivesol-api-814530091538.us-west1.run.app/api/study |
| **Direct Reproducible Cohort CSV Export** | https://survivesol-api-814530091538.us-west1.run.app/api/study.csv |
| **1080p Narrated Live Walkthrough Video** | **YouTube HD:** https://youtu.be/k9KsSkPyNAQ · [`docs/survivesol_demo_1080p.mp4`](docs/survivesol_demo_1080p.mp4) ([Direct Pages Stream](https://jesseforex42-a11y.github.io/survivesol/survivesol_demo_1080p.mp4)) |
| **Automated Test Suite (`node --test`)** | **30 / 30 PASS** (Survival Engine, Live Mainnet USDC/BONK SPL Mint Byte Decoding, Embed SVG Escaping, Devnet SPL Memo v2) |

---

## Product Screenshots (Real Live Captures)

### 1. Front-Page Editorial Lead Story & Interactive Threshold Lab (`1440×900`)
Publication-grade newsprint editorial design with live headline findings dynamically computed from the audited cohort and a one-click survival threshold switcher (`Strict $100K` | `Standard $25K` | `Micro $10K`) that recomputes every stat and chart live.

![SurviveSol Editorial Masthead and Findings](docs/screenshots/01_editorial_masthead_findings.png)

### 2. Age-Cohort Mortality Cliff & Log-Scale Pool Scatterplot (`1440×900`)
Every real pool plotted across log-age (`1h` to `180d+`) vs. log-TVL (`$100` to `$100M`), marking the `< 24h` liquidity cliff (`14.3%` fresh launch survival vs. `88.9%` for `30d+` pools) and highlighting **Active Mint Authority** risks directly with crimson outer rings.

![SurviveSol Survival Charts and Pool Scatterplot](docs/screenshots/02_survival_charts_paradox.png)

### 3. Mobile Editorial Reading Experience (`375×812`)
Zero horizontal overflow (`375 === 375`), clean stacked masthead with `Data powered by CoinGecko API`, and comfortable mobile tap targets.

![SurviveSol Mobile Editorial View](docs/screenshots/03_mobile_editorial.png)

---

## Original Empirical Insight ("What the Numbers Mean")

Across a live rolling multi-DEX cohort (`N = 95` pools, `83/83` unique Solana token mints decoded directly on Solana Mainnet RPC):
1. **The 24-Hour Liquidity Cliff:** Only **`14.3%`** of fresh `< 24h` launches hold real liquid depth (`>= $25K` TVL & `>= $5K` 24h vol; median TVL `$1.6K`), compared with **`88.9%`** of `30d+` pools (median TVL `$217.6K` — over **130× deeper**).
2. **The Launchpad Mint-Authority Paradox:** **`PumpSwap / Pump.fun`** pools show **`100.0%` revoked Mint Authority** (cleanest supply immutability), yet only ~`41–43%` clear the `$25K` survival bar (`$2.4K` median TVL). Conversely, **`Meteora (DLMM/DBC)`** leads survival depth (`79–90%` alive, `$105K–$125K` median TVL), yet **`58–67%`** of its active pools belong to tokens retaining active Mint Authority (bridged, LST, stablecoin, or institutional issuers).
3. **Built to Read, Verify, Embed & Share:**
   - **Drop-In Live Writer Embed (`/embed/survival-card.svg`):** Newsletter, Substack, Mirror, and GitHub authors paste one `<img>` or Markdown tag to embed an always-current `800×420` editorial survival chart.
   - **One-Click 1200×675 Editorial PNG Card + Auto-Written Research Thread:** Exports a crisp shareable chart graphic + exact live cohort citations for X/newsletters.
   - **Full Reproducibility:** Download the full audited dataset as RFC-4180 CSV (`/api/study.csv`) and record the deterministic `SHA-256` study digest on **Solana Devnet (`SPL Memo v2`)**.

---

## System Architecture

```mermaid
flowchart LR
    R["Readers & Writers\n(GitHub Pages Editorial Observatory\n+ Substack/Mirror <img> Embeds)"] -->|"GET /api/study?minTvl=\nGET /api/study.csv\nGET /embed/survival-card.svg\nPOST /api/solana/attest-study"| API["SurviveSol Cloud Run API\n(Node 22, us-west1, $0 Always-Free)"]
    API -->|"180s SWR Cache +\n350ms Pacing + Snapshot Fallback"| CG["CoinGecko On-Chain API\n(new_pools, trending_pools,\npumpswap/meteora/raydium/orca)"]
    API -->|"getMultipleAccounts (50/batch)\nRaw 82B SPL Mint Byte Decoder"| SOLM["Solana Mainnet RPC\n(Mint & Freeze Authority Options)"]
    API -->|"Cohort Survival Engine +\nSHA-256 Digest + Live SVG"| ENG["survivalAnalytics.mjs &\nembedSvg.mjs"]
    API -->|"getLatestBlockhash +\nSPL Memo v2 Base64 Tx"| SOLD["Solana Devnet RPC\n(Research Snapshot Timestamp)"]
```

---

## How CoinGecko API is Used

All CoinGecko On-Chain calls execute strictly server-side in [`backend/src/coingeckoCohort.mjs`](backend/src/coingeckoCohort.mjs) — **zero API keys ever reach the browser**:

- **Endpoints Integrated:**
  - `GET /networks/solana/new_pools?include=base_token,quote_token,dex&page=1..3` — captures the `< 24h` and `1–7d` launch cohort.
  - `GET /networks/solana/trending_pools?include=base_token,quote_token,dex&page=1..2` — captures high-velocity active markets.
  - `GET /networks/solana/dexes/{pumpswap,meteora,raydium,orca}/pools?include=base_token,quote_token,dex` — builds balanced cross-venue comparison cohorts (`PumpSwap`, `Meteora`, `Raydium`, `Orca`).
- **Production Resilience:** Supports both CoinGecko Pro (`COINGECKO_API_KEY`) and public On-Chain mode, 180-second SWR cache, 350ms polite pagination pacing, captured real fallback snapshot (transparently labeled `dataSource`), Unicode BiDi & CSV-formula sanitization ([`backend/src/sanitize.mjs`](backend/src/sanitize.mjs)), and full live telemetry at [`/api/judge-trace`](https://survivesol-api-814530091538.us-west1.run.app/api/judge-trace).

---

## How Solana is Used

1. **Live Solana Mainnet SPL Token / Token-2022 Mint Byte Auditing ([`backend/src/solanaOnChain.mjs`](backend/src/solanaOnChain.mjs)):**
   - Batches up to `50` unique token mints per `getMultipleAccounts` (`base64`) call on `https://api.mainnet-beta.solana.com` and decodes the raw 82-byte SPL Mint layout directly:
     - `offset 0..4 (u32 LE)`: `mintAuthorityOption` (`0` = Revoked/Immutable, `1` = Active Mint Authority)
     - `offset 44 (u8)`: token `decimals`
     - `offset 46..50 (u32 LE)`: `freezeAuthorityOption` (`0` = Revoked, `1` = Active Freeze Authority)
   - Verified in automated live RPC tests against canonical Mainnet mints (`USDC`: `1/1` active; `BONK`: `0/0` revoked).
2. **Solana Devnet Research Snapshot Attestation (`SPL Memo v2`):**
   - `POST /api/solana/attest-study` validates the caller's Base58 pubkey, fetches a live Devnet blockhash, and serializes a Base64 legacy transaction invoking **`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`** recording `SurviveSol|N:<count>|ALIVE:<pct>%|REVOKED:<pct>%|SHA:<hash8>|CG` — inspectable without a wallet extension or signable via Phantom/Solflare on Devnet.

---

## How to Run & Verify Locally

### 1. Run Backend & Full 30-Test Suite (Node 22+)
```bash
cd backend
npm test
PORT=8080 npm start
```

### 2. Verify Live Cloud Run & Writer Embed Endpoints
```bash
# Live judge trace (CoinGecko SWR + Mainnet SPL Mint probe + Devnet blockhash)
curl -sS https://survivesol-api-814530091538.us-west1.run.app/api/judge-trace

# Live cohort study with custom $100K survival threshold
curl -sS "https://survivesol-api-814530091538.us-west1.run.app/api/study?minTvl=100000&minVol=25000"

# Live publication SVG card for writers
curl -sS https://survivesol-api-814530091538.us-west1.run.app/embed/survival-card.svg | head -n 5

# Reproducible cohort CSV
curl -sS https://survivesol-api-814530091538.us-west1.run.app/api/study.csv | head -n 5
```

### 3. Serve the Editorial Observatory Locally
```bash
python3 -m http.server 8794 --directory docs
# Open http://localhost:8794
```

---

## Honest Scope & Residual Limitations

- **Cross-Sectional Live Cohort vs. Full Historical Census:** Public CoinGecko On-Chain endpoints return paginated snapshots of recent, trending, and top DEX pools (~80–120 unique pools per refresh) rather than every historical zero-liquidity token ever minted on Pump.fun; `SurviveSol` states exact sample sizes (`n=...`) on every cohort column and scatter plot so readers interpret survivorship accurately.
- **Devnet Research Receipts:** On-chain SPL Memo v2 study timestamps target Solana Devnet (`$0` real SOL required to verify or sign).
- **Public Rate Limits:** Without a paid `COINGECKO_API_KEY`, rapid upstream bursts may fall back to our 180s SWR cache or captured snapshot, always labeled transparently via `dataSource` and `capturedAt`.

---

**Built by AlphaRail Studio** · Data powered by [CoinGecko API](https://www.coingecko.com) · MIT License
