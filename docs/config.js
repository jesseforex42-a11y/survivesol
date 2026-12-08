/**
 * SurviveSol Frontend Configuration — AlphaRail Studio
 * Zero-build static deployment for GitHub Pages (/docs) wired to live Cloud Run API.
 */
window.SURVIVESOL_CONFIG = Object.freeze({
  studioName: "AlphaRail Studio",
  projectName: "SurviveSol",
  attributionText: "Data powered by CoinGecko API",
  apiBaseUrl: (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const override = params.get("api");
      if (override && /^https?:\/\//i.test(override)) {
        return override.replace(/\/+$/, "");
      }
    } catch {
      // Ignore URL parsing errors
    }
    return "https://survivesol-api-814530091538.us-west1.run.app";
  })(),
  defaultDevnetPayer: "So11111111111111111111111111111111111111112",
  presets: [
    {
      id: "strict",
      label: "Strict",
      sublabel: "$100K TVL · $20K Vol",
      minTvl: 100000,
      minVol: 20000,
    },
    {
      id: "standard",
      label: "Standard",
      sublabel: "$25K TVL · $5K Vol",
      minTvl: 25000,
      minVol: 5000,
    },
    {
      id: "micro",
      label: "Micro",
      sublabel: "$10K TVL · $2K Vol",
      minTvl: 10000,
      minVol: 2000,
    },
  ],
});
