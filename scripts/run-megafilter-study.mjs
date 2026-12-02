import fs from 'node:fs';
import path from 'node:path';

// Load CG_PRO_API_KEY from .env.local or environment (NEVER committed to git)
function loadKey() {
  if (process.env.CG_PRO_API_KEY) return process.env.CG_PRO_API_KEY.trim();
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
    const m = content.match(/^CG_PRO_API_KEY=(.+)$/m);
    if (m) return m[1].trim();
  }
  throw new Error('Missing CG_PRO_API_KEY in environment or .env.local');
}

const apiKey = loadKey();
const headers = { Accept: 'application/json', 'x-cg-pro-api-key': apiKey };
const BASE = 'https://pro-api.coingecko.com/api/v3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cgGet(endpoint) {
  const res = await fetch(`${BASE}${endpoint}`, { headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${endpoint}: ${(await res.text()).slice(0, 160)}`);
  }
  return res.json();
}

// Query exclusive CoinGecko Analyst /onchain/pools/megafilter across cohorts & Solana DEXes
const megafilterQueries = [
  // Newly created <24h cohort
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_max=24&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_max=24&sort=h24_tx_count_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_max=24&sort=h6_trending&page=1',
  // 1-7d attrition cliff cohort (24h to 168h)
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_tx_count_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_volume_usd_desc&page=2',
  // 7-30d retained cohort (168h to 720h)
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_tx_count_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_volume_usd_desc&page=2',
  // >30d Lindy battle-tested cohort (>720h)
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=720&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=720&sort=h24_volume_usd_desc&page=2',
  // Venue-specific slices (PumpSwap, Raydium, Meteora, Orca)
  '/onchain/pools/megafilter?networks=solana&dexes=pumpswap&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=pumpswap&pool_created_hour_min=168&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=raydium&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=meteora&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=orca&sort=h24_volume_usd_desc&page=1',
];

const byAddress = new Map();
for (const q of megafilterQueries) {
  try {
    const json = await cgGet(q);
    for (const item of json.data || []) {
      const addr = item?.attributes?.address;
      if (addr && !byAddress.has(addr)) {
        byAddress.set(addr, item);
      }
    }
    await sleep(180);
  } catch (err) {
    console.warn('Skip query:', err.message);
  }
}

const trending = await cgGet('/onchain/networks/solana/trending_pools?page=1');
const newPools = await cgGet('/onchain/networks/solana/new_pools?page=1');
const categoriesAll = await cgGet('/coins/categories');
const solMarkets = await cgGet(
  '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=25&page=1&price_change_percentage=24h,7d',
);

const wantedCats = [
  'solana-ecosystem',
  'solana-meme-coins',
  'depin',
  'artificial-intelligence',
  'ai-agents',
  'real-world-assets-rwa',
  'decentralized-finance-defi',
  'decentralized-exchange',
];
const categories = (categoriesAll || []).filter((c) => wantedCats.includes(c.id));

// Merge trending + megafilter pools cleanly
for (const item of [...(trending.data || []), ...(newPools.data || [])]) {
  const addr = item?.attributes?.address;
  if (addr && !byAddress.has(addr)) byAddress.set(addr, item);
}

const allPools = [...byAddress.values()];

// Pre-fetch real 36h hourly OHLCV for top 12 pools so instant inspection always renders rich charts
const ohlcvByPool = {};
for (const p of allPools.slice(0, 12)) {
  const addr = p.attributes.address;
  try {
    const o = await cgGet(`/onchain/networks/solana/pools/${addr}/ohlcv/hour?limit=36`);
    ohlcvByPool[addr] = o?.data?.attributes?.ohlcv_list || [];
    await sleep(150);
  } catch {
    // ignore single pool ohlcv failure
  }
}

const out = {
  captured_at: new Date().toISOString(),
  study_pool_count: allPools.length,
  trending_pools: allPools,
  new_pools: [],
  categories,
  solana_markets: solMarkets || [],
  ohlcv_by_pool: ohlcvByPool,
};

fs.writeFileSync(path.resolve(process.cwd(), 'public/seed-snapshot.json'), JSON.stringify(out, null, 2));
console.log(`Successfully built Megafilter empirical dataset: ${allPools.length} unique Solana pools, ${Object.keys(ohlcvByPool).length} OHLCV series.`);
