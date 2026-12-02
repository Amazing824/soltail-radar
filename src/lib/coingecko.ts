import type {
  ApiSettings,
  DexSurvivalSummary,
  EnrichedPool,
  MarketBundle,
  NarrativeSector,
  RawCategory,
  RawOnchainPool,
  SolanaEcosystemCoin,
} from '../types/market';

const STORAGE_CACHE_KEY = 'soltail_radar_bundle_v1';
const STORAGE_SETTINGS_KEY = 'soltail_radar_api_settings_v1';
const CACHE_TTL_MS = 90_000;

export function loadApiSettings(): ApiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ApiSettings>;
      return {
        apiKey: (parsed.apiKey ?? '').trim(),
        tier: parsed.tier === 'pro' || parsed.tier === 'demo' ? parsed.tier : 'public',
      };
    }
  } catch {
    // ignore storage errors
  }
  const envKey = (import.meta.env.VITE_COINGECKO_API_KEY as string | undefined)?.trim() ?? '';
  const envTier = (import.meta.env.VITE_COINGECKO_KEY_TIER as string | undefined)?.trim();
  return {
    apiKey: envKey,
    tier: envKey ? (envTier === 'pro' ? 'pro' : 'demo') : 'public',
  };
}

export function saveApiSettings(settings: ApiSettings): void {
  localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
}

function buildCoinGeckoRequest(path: string, settings: ApiSettings): { url: string; headers: HeadersInit } {
  const isPro = settings.apiKey.length > 0 && settings.tier === 'pro';
  const base = isPro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (settings.apiKey) {
    headers[isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = settings.apiKey;
  }
  return { url: `${base}${path}`, headers };
}

async function fetchCgJson<T>(path: string, settings: ApiSettings): Promise<T> {
  const { url, headers } = buildCoinGeckoRequest(path, settings);
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`CoinGecko HTTP ${res.status} on ${path}`);
  }
  return (await res.json()) as T;
}

function num(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function enrichPool(raw: RawOnchainPool, sourceBucket: 'trending' | 'newly_launched', nowMs: number): EnrichedPool {
  const a = raw.attributes;
  const [baseRaw, quoteRaw] = (a.name || 'UNKNOWN / SOL').split('/').map((s) => s.trim());
  const createdMs = Date.parse(a.pool_created_at || '') || nowMs;
  const ageHours = Math.max(0.05, (nowMs - createdMs) / 3_600_000);
  const ageBucket: EnrichedPool['ageBucket'] =
    ageHours < 24 ? '<24h' : ageHours < 168 ? '1-7d' : ageHours < 720 ? '7-30d' : '>30d';

  const reserveUsd = num(a.reserve_in_usd);
  const fdvUsd = Math.max(num(a.fdv_usd), num(a.market_cap_usd));
  const volume24hUsd = num(a.volume_usd?.h24);
  const volume1hUsd = num(a.volume_usd?.h1);
  const priceUsd = num(a.base_token_price_usd);
  const solPriceUsd = num(a.quote_token_price_usd);

  const tx24 = a.transactions?.h24 ?? { buys: 0, sells: 0, buyers: 0, sellers: 0, unique_traders: 0 };
  const totalTx24 = Math.max(0, (tx24.buys || 0) + (tx24.sells || 0));
  const uniqueTraders24h = Math.max(0, tx24.unique_traders || 0);

  const liquidityToFdvPct = fdvUsd > 0 ? (reserveUsd / fdvUsd) * 100 : 0;
  const turnover24hRatio = reserveUsd > 0 ? volume24hUsd / reserveUsd : 0;
  const txPerUniqueTrader = uniqueTraders24h > 0 ? totalTx24 / uniqueTraders24h : totalTx24 > 0 ? totalTx24 : 0;
  const organicDispersionPct = totalTx24 > 0 ? clamp((uniqueTraders24h / totalTx24) * 100, 0, 100) : 0;
  const buyPressurePct = totalTx24 > 0 ? ((tx24.buys || 0) / totalTx24) * 100 : 50;

  // Transparent 4-factor Long-Tail Survival Score (0-100):
  // 1) Reserve Depth (0-35 pts): $500k+ reserve reaches full depth credit
  const depthPts = clamp(( Math.log10(Math.max(1000, reserveUsd)) - 3 ) / 2.7, 0, 1) * 35;
  // 2) Liquidity-to-FDV Backing (0-25 pts): >= 8% reserve/FDV ratio avoids paper-FDV trap
  const backingPts = clamp(liquidityToFdvPct / 8, 0, 1) * 25;
  // 3) Organic Trader Dispersion (0-20 pts): penalizes wash-trade loops where 1 wallet fires 30+ tx
  const organicPts = clamp(organicDispersionPct / 35, 0, 1) * 20;
  // 4) Lindy Age & Orderflow Balance (0-20 pts): surviving past 7d + balanced two-sided flow
  const agePts = ageHours >= 720 ? 12 : ageHours >= 168 ? 9 : ageHours >= 24 ? 5 : 2;
  const flowBalancePts = clamp(1 - Math.abs(buyPressurePct - 53) / 40, 0, 1) * 8;

  const survivalScore = Math.round(clamp(depthPts + backingPts + organicPts + agePts + flowBalancePts, 0, 100));

  let verdict: EnrichedPool['verdict'] = 'Thin Liquidity Watch';
  if (fdvUsd > 1_000_000 && liquidityToFdvPct < 1.2) {
    verdict = 'Paper FDV Trap';
  } else if (survivalScore >= 72 && reserveUsd >= 100_000) {
    verdict = 'Verified Deep Survivor';
  } else if (survivalScore >= 50) {
    verdict = 'Active Momentum';
  }

  // Constant-product AMM 2% price impact approximation: ~1% of single-sided reserve (~0.5% of total 2-sided reserveUsd)
  const maxSafeOrderUsd2PctImpact = reserveUsd * 0.01;

  const rawMint = raw.relationships?.base_token?.data?.id ?? '';
  const baseMint = rawMint.startsWith('solana_') ? rawMint.slice(7) : rawMint;
  const dexId = raw.relationships?.dex?.data?.id ?? 'solana-dex';

  return {
    id: raw.id,
    address: a.address,
    name: a.name,
    baseSymbol: baseRaw || 'TOKEN',
    quoteSymbol: quoteRaw || 'SOL',
    baseMint,
    dexId,
    sourceBucket,
    createdAt: a.pool_created_at,
    ageHours,
    ageBucket,
    priceUsd,
    solPriceUsd,
    reserveUsd,
    fdvUsd,
    volume24hUsd,
    volume1hUsd,
    priceChange: {
      m5: num(a.price_change_percentage?.m5),
      m15: num(a.price_change_percentage?.m15),
      m30: num(a.price_change_percentage?.m30),
      h1: num(a.price_change_percentage?.h1),
      h6: num(a.price_change_percentage?.h6),
      h24: num(a.price_change_percentage?.h24),
    },
    buys24h: tx24.buys || 0,
    sells24h: tx24.sells || 0,
    buyers24h: tx24.buyers || 0,
    sellers24h: tx24.sellers || 0,
    uniqueTraders24h,
    liquidityToFdvPct,
    turnover24hRatio,
    txPerUniqueTrader,
    organicDispersionPct,
    buyPressurePct,
    survivalScore,
    verdict,
    maxSafeOrderUsd2PctImpact,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildDexSummaries(pools: EnrichedPool[]): DexSurvivalSummary[] {
  const byDex = new Map<string, EnrichedPool[]>();
  for (const p of pools) {
    const list = byDex.get(p.dexId) ?? [];
    list.push(p);
    byDex.set(p.dexId, list);
  }
  const out: DexSurvivalSummary[] = [];
  for (const [dexId, list] of byDex.entries()) {
    const reserves = list.map((x) => x.reserveUsd);
    const totalReserveUsd = reserves.reduce((s, v) => s + v, 0);
    const avgSurvivalScore = Math.round(list.reduce((s, x) => s + x.survivalScore, 0) / list.length);
    const survivedOver7dCount = list.filter((x) => x.ageHours >= 168 && x.reserveUsd >= 25_000).length;
    const avgTxPerTrader = list.reduce((s, x) => s + x.txPerUniqueTrader, 0) / list.length;
    out.push({
      dexId,
      poolCount: list.length,
      totalReserveUsd,
      medianReserveUsd: median(reserves),
      avgSurvivalScore,
      survivedOver7dCount,
      avgTxPerTrader,
    });
  }
  return out.sort((a, b) => b.totalReserveUsd - a.totalReserveUsd);
}

const SECTOR_SHORT_NAMES: Record<string, string> = {
  'solana-ecosystem': 'Solana Core',
  'solana-meme-coins': 'Solana Meme',
  depin: 'DePIN',
  'artificial-intelligence': 'AI Protocols',
  'ai-agents': 'AI Agents',
  'real-world-assets-rwa': 'Tokenized RWA',
  'decentralized-finance-defi': 'DeFi',
  'decentralized-exchange': 'DEX Infrastructure',
};

export function enrichSectors(categories: RawCategory[]): NarrativeSector[] {
  const valid = categories.filter((c) => num(c.market_cap) > 0);
  if (valid.length === 0) return [];
  const turnovers = valid.map((c) => (num(c.volume_24h) / Math.max(1, num(c.market_cap))) * 100);
  const medianTurnover = median(turnovers);

  return valid
    .map((c) => {
      const mcap = num(c.market_cap);
      const chg = num(c.market_cap_change_24h);
      const vol = num(c.volume_24h);
      const volumeToMcapPct = (vol / Math.max(1, mcap)) * 100;

      let quadrant: NarrativeSector['quadrant'] = 'Lagging';
      if (chg >= 0 && volumeToMcapPct >= medianTurnover) quadrant = 'Leading';
      else if (chg >= 0 && volumeToMcapPct < medianTurnover) quadrant = 'Improving';
      else if (chg < 0 && volumeToMcapPct >= medianTurnover) quadrant = 'Weakening';

      return {
        id: c.id,
        shortName: SECTOR_SHORT_NAMES[c.id] ?? c.name,
        name: c.name,
        marketCapUsd: mcap,
        change24hPct: chg,
        volume24hUsd: vol,
        volumeToMcapPct,
        quadrant,
        topCoins: (c.top_3_coins ?? []).slice(0, 3),
      };
    })
    .sort((a, b) => b.change24hPct - a.change24hPct);
}

interface SeedSnapshot {
  captured_at: string;
  study_pool_count?: number;
  trending_pools: RawOnchainPool[];
  new_pools: RawOnchainPool[];
  categories: RawCategory[];
  solana_markets: SolanaEcosystemCoin[];
  ohlcv_by_pool?: Record<string, number[][]>;
  sample_ohlcv?: { pool_address: string; list: number[][] };
}

function assembleBundle(
  trendingRaw: RawOnchainPool[],
  newRaw: RawOnchainPool[],
  categoriesRaw: RawCategory[],
  solMarkets: SolanaEcosystemCoin[],
  fetchedAt: string,
  dataSource: 'live_api' | 'cached_snapshot',
  apiTierLabel: string,
): MarketBundle {
  const nowMs = Date.parse(fetchedAt) || Date.now();
  const seen = new Set<string>();
  const pools: EnrichedPool[] = [];

  for (const r of trendingRaw) {
    const addr = r.attributes?.address;
    if (addr && !seen.has(addr)) {
      seen.add(addr);
      pools.push(enrichPool(r, 'trending', nowMs));
    }
  }
  for (const r of newRaw) {
    const addr = r.attributes?.address;
    if (addr && !seen.has(addr)) {
      seen.add(addr);
      pools.push(enrichPool(r, 'newly_launched', nowMs));
    }
  }

  const solCoin = solMarkets.find((c) => c.symbol.toLowerCase() === 'sol');
  const poolSolPrice = pools.find((p) => p.quoteSymbol === 'SOL' && p.solPriceUsd > 10)?.solPriceUsd ?? 0;
  const solPriceUsd = solCoin?.current_price || poolSolPrice || 0;

  return {
    fetchedAt,
    dataSource,
    apiTierLabel,
    solPriceUsd,
    pools,
    dexSummaries: buildDexSummaries(pools),
    sectors: enrichSectors(categoriesRaw),
    topSolanaCoins: solMarkets.slice(0, 12),
  };
}

export async function fetchMarketBundle(forceRefresh = false): Promise<MarketBundle> {
  const settings = loadApiSettings();
  const tierLabel = settings.apiKey
    ? settings.tier === 'pro'
      ? 'CoinGecko Pro / Analyst API'
      : 'CoinGecko Demo API'
    : 'CoinGecko Public v3 API';

  if (!forceRefresh) {
    try {
      const cachedRaw = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as { ts: number; bundle: MarketBundle };
        if (Date.now() - parsed.ts < CACHE_TTL_MS && parsed.bundle?.pools?.length > 0) {
          return parsed.bundle;
        }
      }
    } catch {
      // ignore cache parse errors
    }
  }

  try {
    const [seedRes, trendingRes, newRes, catsRes, solRes] = await Promise.all([
      fetch('/seed-snapshot.json').then((r) => (r.ok ? (r.json() as Promise<SeedSnapshot>) : null)).catch(() => null),
      fetchCgJson<{ data: RawOnchainPool[] }>('/onchain/networks/solana/trending_pools?page=1', settings),
      fetchCgJson<{ data: RawOnchainPool[] }>('/onchain/networks/solana/new_pools?page=1', settings),
      fetchCgJson<RawCategory[]>('/coins/categories', settings),
      fetchCgJson<SolanaEcosystemCoin[]>(
        '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=20&page=1&price_change_percentage=24h,7d',
        settings,
      ),
    ]);

    const wantedCats = new Set(Object.keys(SECTOR_SHORT_NAMES));
    const filteredCats = (catsRes || []).filter((c) => wantedCats.has(c.id));

    // Merge live real-time pools first, enriched with the Megafilter multi-cohort study dataset
    const mergedTrending = [...(trendingRes.data || []), ...(seedRes?.trending_pools || [])];
    const mergedNew = [...(newRes.data || []), ...(seedRes?.new_pools || [])];

    const bundle = assembleBundle(
      mergedTrending,
      mergedNew,
      filteredCats,
      solRes || [],
      new Date().toISOString(),
      'live_api',
      `${tierLabel} + Megafilter Cohort Study`,
    );
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify({ ts: Date.now(), bundle }));
    return bundle;
  } catch {
    // Graceful fallback to localStorage or bundled verified CoinGecko snapshot when public rate limit hits
    try {
      const cachedRaw = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as { ts: number; bundle: MarketBundle };
        if (parsed.bundle?.pools?.length > 0) {
          return { ...parsed.bundle, dataSource: 'cached_snapshot' };
        }
      }
    } catch {
      // ignore
    }

    const seedRes = await fetch('/seed-snapshot.json');
    const seed = (await seedRes.json()) as SeedSnapshot;
    return assembleBundle(
      seed.trending_pools || [],
      seed.new_pools || [],
      seed.categories || [],
      seed.solana_markets || [],
      seed.captured_at || new Date().toISOString(),
      'cached_snapshot',
      'Cached CoinGecko Snapshot (Rate-Limit Fallback)',
    );
  }
}

export async function fetchPoolHourlyOhlcv(poolAddress: string): Promise<number[][]> {
  const settings = loadApiSettings();
  try {
    const res = await fetchCgJson<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
      `/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?limit=36`,
      settings,
    );
    const list = res.data?.attributes?.ohlcv_list ?? [];
    if (list.length > 0) return list;
  } catch {
    // Public unkeyed /onchain/.../ohlcv requires Demo/Analyst key; try CoinGecko's public GeckoTerminal v2 mirror
    try {
      const gtRes = await fetch(
        `https://api.geckoterminal.com/api/v2/networks/solana/pools/${poolAddress}/ohlcv/hour?limit=36`,
        { headers: { Accept: 'application/json' } },
      );
      if (gtRes.ok) {
        const gtJson = (await gtRes.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
        const gtList = gtJson.data?.attributes?.ohlcv_list ?? [];
        if (gtList.length > 0) return gtList;
      }
    } catch {
      // ignore
    }
    try {
      const seedRes = await fetch('/seed-snapshot.json');
      if (seedRes.ok) {
        const seed = (await seedRes.json()) as SeedSnapshot;
        const preloaded = seed.ohlcv_by_pool?.[poolAddress];
        if (preloaded && preloaded.length > 0) return preloaded;
      }
    } catch {
      // ignore
    }
  }
  return [];
}

export function generateAnalystBrief(bundle: MarketBundle): string {
  const topSector = bundle.sectors[0];
  const laggingSector = bundle.sectors[bundle.sectors.length - 1];
  const deepSurvivors = bundle.pools.filter((p) => p.verdict === 'Verified Deep Survivor');
  const paperTraps = bundle.pools.filter((p) => p.verdict === 'Paper FDV Trap');
  const bestPool = [...bundle.pools].sort((a, b) => b.survivalScore - a.survivalScore)[0];
  const newCohort = bundle.pools.filter((p) => p.ageBucket === '<24h');
  const matureCohort = bundle.pools.filter((p) => p.ageBucket === '7-30d' || p.ageBucket === '>30d');

  const medianNewLiq = median(newCohort.map((p) => p.reserveUsd));
  const medianMatureLiq = median(matureCohort.map((p) => p.reserveUsd));

  const lines: string[] = [
    `SOLANA LONG-TAIL MARKET BRIEF (${new Date(bundle.fetchedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC)`,
    ``,
    `1. Narrative Rotation: ${
      topSector
        ? `${topSector.shortName} leads 24h capital momentum (${topSector.change24hPct >= 0 ? '+' : ''}${topSector.change24hPct.toFixed(2)}% mcap, ${topSector.volumeToMcapPct.toFixed(1)}% vol/mcap velocity [${topSector.quadrant}])`
        : 'Sector rotation balanced'
    }${
      laggingSector && laggingSector.id !== topSector?.id
        ? `, while ${laggingSector.shortName} lags (${laggingSector.change24hPct.toFixed(2)}%).`
        : '.'
    }`,
    `2. Pool Survival Cliff: Across ${bundle.pools.length} active & newly launched Solana DEX pools, ${deepSurvivors.length} qualify as Verified Deep Survivors (>=72 score & >=$100K reserve), whereas ${paperTraps.length} exhibit Paper-FDV Trap dynamics (<1.2% reserve-to-FDV backing).`,
    `3. Liquidity Retention by Age: Newly launched <24h pools hold a median reserve of $${Math.round(medianNewLiq).toLocaleString()} vs. $${Math.round(medianMatureLiq).toLocaleString()} among >7d surviving pools.`,
    bestPool
      ? `4. Highest-Conviction Pool Structure: ${bestPool.name} on ${bestPool.dexId.toUpperCase()} scores ${bestPool.survivalScore}/100 ($${Math.round(bestPool.reserveUsd).toLocaleString()} reserve, ${bestPool.liquidityToFdvPct.toFixed(1)}% FDV backing, ${bestPool.uniqueTraders24h.toLocaleString()} unique 24h traders).`
      : '',
    ``,
    `Data powered by CoinGecko API (coingecko.com/en/api) via SolTail Radar.`,
  ];
  return lines.filter(Boolean).join('\n');
}
