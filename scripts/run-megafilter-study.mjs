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
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_max=24&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_max=24&sort=h24_tx_count_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_max=24&sort=h6_trending&page=1',
  // 1-7d attrition cliff cohort (24h to 168h)
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_volume_usd_desc&page=3',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=24&pool_created_hour_max=168&sort=h24_tx_count_desc&page=1',
  // 7-30d retained cohort (168h to 720h)
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_volume_usd_desc&page=3',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=168&pool_created_hour_max=720&sort=h24_tx_count_desc&page=1',
  // >30d Lindy battle-tested cohort (>720h)
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=720&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=720&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=720&sort=h24_volume_usd_desc&page=3',
  '/onchain/pools/megafilter?networks=solana&pool_created_hour_min=720&sort=h24_tx_count_desc&page=1',
  // Venue-specific slices (PumpSwap, Raydium, Raydium-CLMM, Meteora, Orca, FluxBeam)
  '/onchain/pools/megafilter?networks=solana&dexes=pumpswap&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=pumpswap&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&dexes=pumpswap&pool_created_hour_min=168&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=raydium&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=raydium&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&dexes=raydium-clmm&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=meteora&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=meteora&sort=h24_volume_usd_desc&page=2',
  '/onchain/pools/megafilter?networks=solana&dexes=orca&sort=h24_volume_usd_desc&page=1',
  '/onchain/pools/megafilter?networks=solana&dexes=orca&sort=h24_volume_usd_desc&page=2',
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

// Exclude single-sided CLMM phantom-reserve spoofs when choosing priority pools for OHLCV & SPL token audits
function isPhantomSpoof(p) {
  const res = Number(p.attributes?.reserve_in_usd || 0);
  const fdv = Math.max(Number(p.attributes?.fdv_usd || 0), Number(p.attributes?.market_cap_usd || 0));
  const traders = p.attributes?.transactions?.h24?.unique_traders || 0;
  const vol = Number(p.attributes?.volume_usd?.h24 || 0);
  const ratio = fdv > 0 ? res / fdv : 0;
  return (
    (res > 20_000_000 && (ratio > 0.8 || traders < 50)) ||
    (res > 5_000_000 && traders < 20 && vol / Math.max(1, res) < 0.02) ||
    (res > 500_000 && traders < 6)
  );
}

const organicLiquid = allPools
  .filter((p) => !isPhantomSpoof(p) && Number(p.attributes?.reserve_in_usd || 0) >= 50_000 && (p.attributes?.transactions?.h24?.unique_traders || 0) >= 25)
  .sort((a, b) => Number(b.attributes?.reserve_in_usd || 0) - Number(a.attributes?.reserve_in_usd || 0));

const trapCandidates = allPools.filter((p) => {
  if (isPhantomSpoof(p)) return false;
  const fdv = Number(p.attributes?.fdv_usd || 0);
  const res = Number(p.attributes?.reserve_in_usd || 0);
  return fdv > 1_000_000 && res > 5_000 && (res / fdv) * 100 < 1.2;
});

const priorityPools = [];
const seenPriority = new Set();
for (const p of [...organicLiquid.slice(0, 22), ...trapCandidates.slice(0, 6)]) {
  const addr = p.attributes?.address;
  if (addr && !seenPriority.has(addr)) {
    seenPriority.add(addr);
    priorityPools.push(p);
  }
}

const ohlcvByPool = {};
for (const p of priorityPools.slice(0, 28)) {
  const addr = p.attributes.address;
  try {
    const o = await cgGet(`/onchain/networks/solana/pools/${addr}/ohlcv/hour?limit=36`);
    ohlcvByPool[addr] = o?.data?.attributes?.ohlcv_list || [];
    await sleep(130);
  } catch {
    // ignore single pool ohlcv failure
  }
}

// Pre-fetch SPL Token Holder Concentration & Mint/Freeze Authority Audit for top unique base tokens
const uniqueBaseMints = [];
const seenMints = new Set();
for (const p of [...priorityPools, ...organicLiquid, ...allPools]) {
  const rawId = p.relationships?.base_token?.data?.id || '';
  const mint = rawId.startsWith('solana_') ? rawId.slice(7) : '';
  if (mint && !seenMints.has(mint)) {
    seenMints.add(mint);
    uniqueBaseMints.push(mint);
  }
  if (uniqueBaseMints.length >= 45) break;
}

const tokenIntelByMint = {};
for (const mint of uniqueBaseMints) {
  try {
    const info = await cgGet(`/onchain/networks/solana/tokens/${mint}/info`);
    const attrs = info?.data?.attributes;
    if (attrs) {
      const holders = attrs.holders;
      const dist = holders?.distribution_percentage;
      const top10 = dist?.top_10 !== undefined && dist?.top_10 !== null ? Number(dist.top_10) : null;
      const next10 = dist?.['11_20'] !== undefined && dist?.['11_20'] !== null ? Number(dist['11_20']) : 0;
      tokenIntelByMint[mint] = {
        symbol: attrs.symbol || 'SPL',
        gtScore: typeof attrs.gt_score === 'number' ? Math.round(attrs.gt_score * 10) / 10 : null,
        holderCount: typeof holders?.count === 'number' ? holders.count : null,
        top10Pct: Number.isFinite(top10) && top10 > 0 ? Math.round(top10 * 10) / 10 : null,
        top20Pct: Number.isFinite(top10) && top10 > 0 ? Math.round((top10 + next10) * 10) / 10 : null,
        mintAuthorityRevoked:
          typeof attrs.mint_authority === 'string' ? attrs.mint_authority.toLowerCase() === 'no' : null,
        freezeAuthorityRevoked:
          typeof attrs.freeze_authority === 'string' ? attrs.freeze_authority.toLowerCase() === 'no' : null,
      };
    }
    await sleep(125);
  } catch {
    // ignore single token info failure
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
  token_intel_by_mint: tokenIntelByMint,
};

fs.writeFileSync(path.resolve(process.cwd(), 'public/seed-snapshot.json'), JSON.stringify(out, null, 2));
console.log(
  `Successfully built Megafilter empirical dataset: ${allPools.length} unique Solana pools, ${Object.keys(ohlcvByPool).length} OHLCV series, ${Object.keys(tokenIntelByMint).length} SPL token holder audits.`,
);
