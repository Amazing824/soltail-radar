# SolTail Radar — Solana Long-Tail Narrative Rotation & DEX Pool Survival Terminal

Built from scratch starting **December 2, 2026** for the **Superteam x CoinGecko Long Tail Hackathon** (*Track: Analytics, Data & Media with CoinGecko Data*).

**Live Terminal:** [https://amazing824.github.io/soltail-radar/](https://amazing824.github.io/soltail-radar/)

SolTail Radar turns raw Solana onchain pool telemetry and cross-sector market data into actionable market structure insights: separating **Verified Deep Survivors** from **Paper-FDV Liquidity Traps**, tracking **Solana DEX / Launchpad survival cohorts**, mapping **Relative Narrative Rotation**, and generating **drop-in live embeds & shareable analyst briefs**.

Data powered by [CoinGecko API](https://www.coingecko.com/en/api).

---

## Key Analytical Insights ("Show What the Numbers Mean")

1. **Long-Tail Survival Score (0–100), Paper-FDV Trap & Wash-Loop Detection**
   - Combines 4 transparent orthogonal factors: **AMM Reserve Depth** (35 pts), **Liquidity-to-FDV Backing %** (25 pts), **Organic Trader Dispersion** (`unique_traders / total_tx` to penalize single-wallet wash loops, 20 pts), and **Lindy Pool Age + Orderflow Balance** (20 pts).
   - Flags pools sporting `>$1M` headline FDV on `<1.2%` real reserve backing as **Paper-FDV Traps**, and flags pools firing `>=18 tx/wallet` on `>=$25K` 24h volume as **Wash-Loop Suspects**.
2. **SPL Supply Concentration & Authority Audit**
   - Audits base SPL tokens via CoinGecko Onchain token intelligence (`holders.count`, **Top-10 Whale %**, **SPL Mint & Freeze Authority** revocation status, and **CoinGecko GT Trust Score**) alongside hourly **36h OHLCV Candlesticks + Volume Microstructure**.
3. **Pool Age Cohort & Launchpad / DEX Venue Survival Study**
   - Segments hundreds of active and newly created Solana pools into `<24h (Launch)`, `1–7d (Attrition Cliff)`, `7–30d (Retained)`, and `>30d (Lindy)` cohorts and compares median reserve depth and trader dispersion across **PumpSwap, Raydium, Raydium CLMM, Meteora, and Orca**.
4. **Narrative Relative Rotation Matrix (RRG Quadrants)**
   - Maps 24h market-cap momentum against volume-to-market-cap velocity across **Solana Meme, Tokenized RWA, AI Agents, DePIN, DeFi, and DEX Infrastructure** into `Leading`, `Improving`, `Weakening`, and `Lagging` quadrants, paired with live Solana ecosystem bellwethers.
5. **Live Media Embeds, One-Click CSV & Auto-Generated Data Stories**
   - Every Solana pool can be exported as a drop-in live `<iframe>` widget (`/?embed=<pool_address>`) for newsletters and research blogs, exported to **CSV**, downloaded as a **Markdown Research Report**, or shared directly on X.

---

## How CoinGecko API is Used

All core analytics are driven by real CoinGecko endpoints (`src/lib/coingecko.ts`), supporting zero-config Public v3 access, Demo keys, and Hackathon **Analyst / Pro keys** (`pro-api.coingecko.com`):

- `GET /onchain/pools/megafilter` *(Analyst Plan Exclusive via `npm run study`)* — Multi-cohort empirical scan across `<24h`, `1-7d`, `7-30d`, and `>30d` pool creation windows and Solana DEX venues (`pumpswap`, `raydium`, `raydium-clmm`, `meteora`, `orca`), merged seamlessly with live browser feeds.
- `GET /onchain/networks/solana/tokens/{address}/info` — SPL token holder count, Top-10 whale concentration %, Mint/Freeze authority status, and CoinGecko GT Trust Score.
- `GET /onchain/networks/solana/trending_pools` — Live trending Solana DEX pools, multi-timeframe price changes (`5m` to `24h`), 24h buy/sell counts, `unique_traders`, `fdv_usd`, `reserve_in_usd`, and DEX venue relationships.
- `GET /onchain/networks/solana/new_pools` — Newly launched Solana long-tail pools for `<24h` launchpad attrition and liquidity retention benchmarking.
- `GET /onchain/networks/solana/pools/{address}/ohlcv/hour?limit=36` — On-demand hourly OHLCV candlesticks + volume bars rendered in the Pool Microstructure Inspector and standalone media embed cards.
- `GET /coins/categories` — Cross-sector market cap, 24h market-cap delta, and 24h volume used to compute Relative Rotation Quadrants.
- `GET /coins/markets?vs_currency=usd&category=solana-ecosystem` — Live SOL benchmark pricing and ecosystem liquidity bellwethers.
- **Resilient Caching:** Uses a 90-second `localStorage` cache plus a timestamped real CoinGecko empirical dataset (`public/seed-snapshot.json`) so judges never hit blank screens under public rate limits.

---

## How Solana is Used

1. **Solana Onchain DEX Microstructure (`network=solana`):** Audits real Solana AMM pools across Raydium, PumpSwap, Meteora, and Orca, linking directly to **Solscan** and **GeckoTerminal** pool accounts.
2. **Solana Wallet Connection & Mainnet RPC Balance Sizing (`src/lib/solana.ts`):**
   - Connects directly to injected **Phantom** or **Solflare** wallets (read-only, zero signing risk) or inspects any pasted Base58 Solana mainnet public key via Solana JSON-RPC (`getBalance`).
   - Automatically sizes a simulated swap clip (defaulting to 10% of wallet SOL value) and computes constant-product AMM slippage impact against every audited Solana pool, highlighting how many pools can absorb the user's clip under `<=2%` price impact.

---

## Setup & Local Development

### Prerequisites
- Node.js `>=18` (or `bun >=1.1`)

### Quickstart

```bash
# 1. Clone repository and enter directory
git clone https://github.com/Amazing824/soltail-radar.git
cd soltail-radar

# 2. Copy environment template (optional — works without keys out of the box)
cp .env.example .env

# 3. Install dependencies and start dev server
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. To test the **Standalone Live Embed Mode**, open `http://localhost:5173/?embed=<any_solana_pool_address>`.

### Production Build Verification

```bash
npm run build
npm run preview
```

---

## Screenshots

### 1. Terminal Overview, KPI Strip & Solana Wallet Slippage Guardrail
![SolTail Radar Overview](docs/screenshots/01-overview-terminal.png)

### 2. Narrative Relative Rotation Quadrant & DEX Venue Survival Study
![Narrative Rotation and DEX Survival](docs/screenshots/02-rotation-and-survival.png)

### 3. Onchain Pool Scanner, 36h OHLCV Candlesticks & SPL Whale Concentration Audit
![Pool Inspector and OHLCV Candlesticks](docs/screenshots/03-pool-inspector-ohlcv.png)

### 4. Standalone Live Media & Research Embed Card (`/?embed=<pool_address>`)
![Standalone Live Embed Widget](docs/screenshots/04-writer-embed-card.png)
