import type {
  ApiSettings,
  DexSurvivalSummary,
  EnrichedPool,
  MarketBundle,
  NarrativeSector,
  RawCategory,
  RawOnchainPool,
  SolanaEcosystemCoin,
  TokenOnchainIntel,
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
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (settings.apiKey.length > 0) {
    const isPro = settings.tier === 'pro';
    const base = isPro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
    headers[isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = settings.apiKey;
    return { url: `${base}${path}`, headers };
  }
  // Unkeyed browser mode: CoinGecko /onchain/* on api.coingecko.com requires a key header,
  // whereas CoinGecko's public GeckoTerminal v2 mirror serves identical JSON:API schema keyless with CORS.
  if (path.startsWith('/onchain/')) {
    const gtPath = path.replace(/^\/onchain/, '');
    return { url: `https://api.geckoterminal.com/api/v2${gtPath}`, headers };
  }
  return { url: `https://api.coingecko.com/api/v3${path}`, headers };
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

  // Detect single-sided CLMM phantom-reserve spoofs (fake tokens placing >80% of FDV single-sided with <50 wallets)
  const phantomSpoof =
    (reserveUsd > 20_000_000 && (liquidityToFdvPct > 80 || uniqueTraders24h < 50)) ||
    (reserveUsd > 5_000_000 && uniqueTraders24h < 20 && turnover24hRatio < 0.02) ||
    (reserveUsd > 500_000 && uniqueTraders24h < 6);

  const rawScore = Math.round(clamp(depthPts + backingPts + organicPts + agePts + flowBalancePts, 0, 100));
  const survivalScore = phantomSpoof ? Math.min(12, rawScore) : reserveUsd < 1_000 ? Math.min(18, rawScore) : rawScore;
  const washSuspect = !phantomSpoof && txPerUniqueTrader >= 18 && volume24hUsd >= 25_000;

  let verdict: EnrichedPool['verdict'] = 'Thin Liquidity Watch';
  if (phantomSpoof) {
    verdict = 'Phantom CLMM Spoof';
  } else if (fdvUsd > 1_000_000 && liquidityToFdvPct < 1.2 && reserveUsd < 250_000) {
    verdict = 'Paper FDV Trap';
  } else if (survivalScore >= 72 && reserveUsd >= 100_000 && uniqueTraders24h >= 25) {
    verdict = 'Verified Deep Survivor';
  } else if (survivalScore >= 50 && reserveUsd >= 10_000) {
    verdict = 'Active Momentum';
  }

  // Constant-product AMM 2% price impact approximation (0 for single-sided spoofed reserves)
  const maxSafeOrderUsd2PctImpact = phantomSpoof ? 0 : reserveUsd * 0.01;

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
    washSuspect,
    phantomSpoof,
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
    if (p.phantomSpoof) continue;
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
  token_intel_by_mint?: Record<string, TokenOnchainIntel>;
  sample_ohlcv?: { pool_address: string; list: number[][] };
}

let cachedSeedPromise: Promise<SeedSnapshot | null> | null = null;
function loadSeedSnapshot(): Promise<SeedSnapshot | null> {
  if (!cachedSeedPromise) {
    cachedSeedPromise = fetch(`${import.meta.env.BASE_URL}seed-snapshot.json`)
      .then((r) => (r.ok ? (r.json() as Promise<SeedSnapshot>) : null))
      .catch(() => null);
  }
  return cachedSeedPromise;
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
      loadSeedSnapshot(),
      fetchCgJson<{ data: RawOnchainPool[] }>('/onchain/networks/solana/trending_pools?page=1', settings).catch(
        () => null,
      ),
      fetchCgJson<{ data: RawOnchainPool[] }>('/onchain/networks/solana/new_pools?page=1', settings).catch(() => null),
      fetchCgJson<RawCategory[]>('/coins/categories', settings).catch(() => null),
      fetchCgJson<SolanaEcosystemCoin[]>(
        '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=20&page=1&price_change_percentage=24h,7d',
        settings,
      ).catch(() => null),
    ]);

    const gotAnyLive = Boolean(
      (trendingRes?.data && trendingRes.data.length > 0) ||
        (newRes?.data && newRes.data.length > 0) ||
        (catsRes && catsRes.length > 0),
    );
    if (!gotAnyLive) {
      throw new Error('All live endpoints rate-limited; using verified snapshot');
    }

    const wantedCats = new Set(Object.keys(SECTOR_SHORT_NAMES));
    const sourceCats = catsRes && catsRes.length > 0 ? catsRes : seedRes?.categories || [];
    const filteredCats = sourceCats.filter((c) => wantedCats.has(c.id));
    const sourceSol = solRes && solRes.length > 0 ? solRes : seedRes?.solana_markets || [];

    // Merge live real-time pools first, enriched with the Megafilter multi-cohort study dataset
    const mergedTrending = [...(trendingRes?.data || []), ...(seedRes?.trending_pools || [])];
    const mergedNew = [...(newRes?.data || []), ...(seedRes?.new_pools || [])];

    const bundle = assembleBundle(
      mergedTrending,
      mergedNew,
      filteredCats,
      sourceSol,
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

    const seed = await loadSeedSnapshot();
    return assembleBundle(
      seed?.trending_pools || [],
      seed?.new_pools || [],
      seed?.categories || [],
      seed?.solana_markets || [],
      seed?.captured_at || new Date().toISOString(),
      'cached_snapshot',
      'Cached CoinGecko Snapshot (Rate-Limit Fallback)',
    );
  }
}

function parseRawTokenIntel(attrs: Record<string, unknown> | undefined): TokenOnchainIntel | null {
  if (!attrs) return null;
  const holders = attrs.holders as
    | { count?: number | null; distribution_percentage?: Record<string, string | number | null> }
    | undefined;
  const dist = holders?.distribution_percentage;
  const top10 = dist?.top_10 !== undefined && dist?.top_10 !== null ? num(dist.top_10) : null;
  const next10 = dist?.['11_20'] !== undefined && dist?.['11_20'] !== null ? num(dist['11_20']) : 0;
  return {
    symbol: typeof attrs.symbol === 'string' ? attrs.symbol : 'SPL',
    gtScore: typeof attrs.gt_score === 'number' ? Math.round(attrs.gt_score * 10) / 10 : null,
    holderCount: typeof holders?.count === 'number' ? holders.count : null,
    top10Pct: top10 !== null && top10 > 0 ? Math.round(top10 * 10) / 10 : null,
    top20Pct: top10 !== null && top10 > 0 ? Math.round((top10 + next10) * 10) / 10 : null,
    mintAuthorityRevoked:
      typeof attrs.mint_authority === 'string' ? attrs.mint_authority.toLowerCase() === 'no' : null,
    freezeAuthorityRevoked:
      typeof attrs.freeze_authority === 'string' ? attrs.freeze_authority.toLowerCase() === 'no' : null,
  };
}

export async function fetchTokenOnchainIntel(baseMint: string): Promise<TokenOnchainIntel | null> {
  if (!baseMint) return null;
  const settings = loadApiSettings();
  if (settings.apiKey) {
    try {
      const res = await fetchCgJson<{ data?: { attributes?: Record<string, unknown> } }>(
        `/onchain/networks/solana/tokens/${baseMint}/info`,
        settings,
      );
      const parsed = parseRawTokenIntel(res.data?.attributes);
      if (parsed) return parsed;
    } catch {
      // fall through
    }
  }

  const seed = await loadSeedSnapshot();
  if (seed?.token_intel_by_mint?.[baseMint]) {
    return seed.token_intel_by_mint[baseMint];
  }

  try {
    const gtRes = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${baseMint}/info`, {
      headers: { Accept: 'application/json' },
    });
    if (gtRes.ok) {
      const gtJson = (await gtRes.json()) as { data?: { attributes?: Record<string, unknown> } };
      const parsed = parseRawTokenIntel(gtJson.data?.attributes);
      if (parsed) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildPoolsCsv(pools: EnrichedPool[]): string {
  const header = [
    'pool_name',
    'pool_address',
    'base_mint',
    'dex_venue',
    'age_hours',
    'age_cohort',
    'price_usd',
    'reserve_usd',
    'fdv_usd',
    'reserve_to_fdv_pct',
    'volume_24h_usd',
    'price_change_24h_pct',
    'unique_traders_24h',
    'tx_per_unique_trader',
    'wash_loop_suspect',
    'survival_score',
    'structure_verdict',
    'max_safe_clip_2pct_usd',
  ];
  const rows = pools.map((p) =>
    [
      `"${p.name.replace(/"/g, '""')}"`,
      p.address,
      p.baseMint,
      p.dexId,
      p.ageHours.toFixed(2),
      p.ageBucket,
      p.priceUsd,
      Math.round(p.reserveUsd),
      Math.round(p.fdvUsd),
      p.liquidityToFdvPct.toFixed(3),
      Math.round(p.volume24hUsd),
      p.priceChange.h24.toFixed(2),
      p.uniqueTraders24h,
      p.txPerUniqueTrader.toFixed(2),
      p.washSuspect ? 'true' : 'false',
      p.survivalScore,
      `"${p.verdict}"`,
      Math.round(p.maxSafeOrderUsd2PctImpact),
    ].join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export async function fetchPoolHourlyOhlcv(poolAddress: string): Promise<number[][]> {
  const settings = loadApiSettings();
  // Prefer bundled 36h study series immediately when keyless if available, otherwise hit keyless GeckoTerminal v2
  try {
    const res = await fetchCgJson<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
      `/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?limit=36`,
      settings,
    );
    const list = res.data?.attributes?.ohlcv_list ?? [];
    if (list.length > 0) return list;
  } catch {
    // Fall back cleanly to pre-warmed 36h OHLCV series in seed-snapshot.json
  }
  const seed = await loadSeedSnapshot();
  return seed?.ohlcv_by_pool?.[poolAddress] ?? [];
}

export function generateAnalystBrief(bundle: MarketBundle): string {
  const topSector = bundle.sectors[0];
  const laggingSector = bundle.sectors[bundle.sectors.length - 1];
  const deepSurvivors = bundle.pools.filter((p) => p.verdict === 'Verified Deep Survivor');
  const paperTraps = bundle.pools.filter(
    (p) => p.verdict === 'Paper FDV Trap' || p.verdict === 'Phantom CLMM Spoof',
  );
  const spoofPools = bundle.pools.filter((p) => p.phantomSpoof);
  const organicPools = bundle.pools.filter((p) => !p.phantomSpoof);
  const bestPool = [...organicPools].sort((a, b) => b.survivalScore - a.survivalScore)[0];
  const newCohort = organicPools.filter((p) => p.ageBucket === '<24h');
  const matureCohort = organicPools.filter((p) => p.ageBucket === '7-30d' || p.ageBucket === '>30d');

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
    `2. Pool Survival & Spoof Defense: Across ${bundle.pools.length} Solana DEX pools, ${deepSurvivors.length} qualify as Verified Deep Survivors (>=72 score, >=$100K real reserve, >=25 traders), while ${paperTraps.length} are flagged as Liquidity Traps (${spoofPools.length} single-sided CLMM phantom-reserve spoofs quarantined from TVL).`,
    `3. Liquidity Retention by Age: Newly launched <24h pools hold a median reserve of $${Math.round(medianNewLiq).toLocaleString()} vs. $${Math.round(medianMatureLiq).toLocaleString()} among >7d surviving pools.`,
    bestPool
      ? `4. Highest-Conviction Pool Structure: ${bestPool.name} on ${bestPool.dexId.toUpperCase()} scores ${bestPool.survivalScore}/100 ($${Math.round(bestPool.reserveUsd).toLocaleString()} reserve, ${bestPool.liquidityToFdvPct.toFixed(1)}% FDV backing, ${bestPool.uniqueTraders24h.toLocaleString()} unique 24h traders).`
      : '',
    ``,
    `Data powered by CoinGecko API (coingecko.com/en/api) via SolTail Radar.`,
  ];
  return lines.filter(Boolean).join('\n');
}
