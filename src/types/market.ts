export interface TimeframeValues<T = string> {
  m5: T;
  m15: T;
  m30: T;
  h1: T;
  h6: T;
  h24: T;
}

export interface TxCohort {
  buys: number;
  sells: number;
  buyers: number;
  sellers: number;
  unique_traders: number;
}

export interface RawOnchainPool {
  id: string;
  type: string;
  attributes: {
    base_token_price_usd: string | null;
    quote_token_price_usd: string | null;
    address: string;
    name: string;
    pool_created_at: string;
    fdv_usd: string | null;
    market_cap_usd: string | null;
    price_change_percentage: TimeframeValues<string>;
    transactions: TimeframeValues<TxCohort>;
    volume_usd: TimeframeValues<string>;
    reserve_in_usd: string | null;
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

export interface EnrichedPool {
  id: string;
  address: string;
  name: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseMint: string;
  dexId: string;
  sourceBucket: 'trending' | 'newly_launched';
  createdAt: string;
  ageHours: number;
  ageBucket: '<24h' | '1-7d' | '7-30d' | '>30d';
  priceUsd: number;
  solPriceUsd: number;
  reserveUsd: number;
  fdvUsd: number;
  volume24hUsd: number;
  volume1hUsd: number;
  priceChange: {
    m5: number;
    m15: number;
    m30: number;
    h1: number;
    h6: number;
    h24: number;
  };
  buys24h: number;
  sells24h: number;
  buyers24h: number;
  sellers24h: number;
  uniqueTraders24h: number;
  liquidityToFdvPct: number;
  turnover24hRatio: number;
  txPerUniqueTrader: number;
  organicDispersionPct: number;
  buyPressurePct: number;
  survivalScore: number;
  washSuspect: boolean;
  phantomSpoof: boolean;
  verdict:
    | 'Verified Deep Survivor'
    | 'Active Momentum'
    | 'Thin Liquidity Watch'
    | 'Paper FDV Trap'
    | 'Phantom CLMM Spoof';
  maxSafeOrderUsd2PctImpact: number;
}

export interface TokenOnchainIntel {
  symbol: string;
  gtScore: number | null;
  holderCount: number | null;
  top10Pct: number | null;
  top20Pct: number | null;
  mintAuthorityRevoked: boolean | null;
  freezeAuthorityRevoked: boolean | null;
}

export interface RawCategory {
  id: string;
  name: string;
  market_cap: number | null;
  market_cap_change_24h: number | null;
  volume_24h: number | null;
  top_3_coins?: string[];
  updated_at?: string;
}

export interface NarrativeSector {
  id: string;
  shortName: string;
  name: string;
  marketCapUsd: number;
  change24hPct: number;
  volume24hUsd: number;
  volumeToMcapPct: number;
  quadrant: 'Leading' | 'Improving' | 'Weakening' | 'Lagging';
  topCoins: string[];
}

export interface SolanaEcosystemCoin {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  market_cap: number;
  total_volume: number;
  price_change_percentage_24h: number | null;
  price_change_percentage_7d_in_currency?: number | null;
}

export interface DexSurvivalSummary {
  dexId: string;
  poolCount: number;
  totalReserveUsd: number;
  medianReserveUsd: number;
  avgSurvivalScore: number;
  survivedOver7dCount: number;
  avgTxPerTrader: number;
}

export interface MarketBundle {
  fetchedAt: string;
  dataSource: 'live_api' | 'cached_snapshot';
  apiTierLabel: string;
  solPriceUsd: number;
  pools: EnrichedPool[];
  dexSummaries: DexSurvivalSummary[];
  sectors: NarrativeSector[];
  topSolanaCoins: SolanaEcosystemCoin[];
}

export interface ApiSettings {
  apiKey: string;
  tier: 'public' | 'demo' | 'pro';
}
