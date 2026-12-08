# SurviveSol Backend — AlphaRail Studio

Live Solana Launchpad Survival Observatory & Editorial Data Story API powered by CoinGecko On-Chain Data and Solana Mainnet/Devnet RPCs.

## Live Cloud Run Service
- **URL:** `https://survivesol-api-2xae7isffa-uw.a.run.app`
- **Region:** `us-west1` (256Mi memory, 1 CPU, min-instances 0, max-instances 2)

## Endpoints
- `GET /health` — Service & SWR cache telemetry
- `GET /api/judge-trace` — Live CoinGecko SWR, Solana Mainnet SPL Mint probe (USDC + BONK), Devnet blockhash, and test status
- `GET /api/study` — Full empirical survival dataset (`summary`, `ageCohorts`, `venues`, `insights`, `pools`, `shareThreadText`, `snapshotHash`), supports `?minTvl=...&minVol=...`
- `GET /api/study.csv` — Downloadable RFC-4180 CSV cohort export
- `GET /embed/survival-card.svg` — Live auto-updating `800x420` editorial SVG research card for writers
- `POST /api/solana/attest-study` — Generates a Solana Devnet SPL Memo v2 Base64 transaction anchoring the study snapshot SHA-256

## Test Suite
```bash
cd backend
npm test
```
