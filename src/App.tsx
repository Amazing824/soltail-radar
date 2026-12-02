import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  Share2,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import {
  fetchMarketBundle,
  generateAnalystBrief,
  loadApiSettings,
  saveApiSettings,
} from './lib/coingecko';
import {
  connectInjectedWallet,
  fetchSolBalance,
  hasInjectedSolanaWallet,
  isValidSolanaAddress,
} from './lib/solana';
import { fmtAge, fmtPct, fmtUsd, shortAddr } from './lib/format';
import type { ApiSettings, EnrichedPool } from './types/market';
import { NarrativeQuadrant } from './components/NarrativeQuadrant';
import { DexSurvivalPanel } from './components/DexSurvivalPanel';
import { PoolInspector } from './components/PoolInspector';

type FilterMode = 'all' | 'survivors' | 'new_24h' | 'traps';

export const App: React.FC = () => {
  const queryClient = useQueryClient();
  const embedPoolAddr = useMemo(() => new URLSearchParams(window.location.search).get('embed'), []);

  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [dexFilter, setDexFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAddress, setSelectedAddress] = useState<string | null>(embedPoolAddr);

  // Solana wallet & trade sizing state
  const [walletInput, setWalletInput] = useState('');
  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [walletLabel, setWalletLabel] = useState<string>('');
  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [orderUsd, setOrderUsd] = useState<number>(1000);

  // API Settings modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiSettings, setApiSettings] = useState<ApiSettings>(() => loadApiSettings());
  const [copiedBrief, setCopiedBrief] = useState(false);

  const marketQuery = useQuery({
    queryKey: ['market-bundle', apiSettings.apiKey, apiSettings.tier],
    queryFn: () => fetchMarketBundle(false),
    staleTime: 60_000,
  });

  const bundle = marketQuery.data;

  const filteredPools = useMemo(() => {
    if (!bundle) return [];
    return bundle.pools
      .filter((p) => {
        if (filterMode === 'survivors' && p.verdict !== 'Verified Deep Survivor') return false;
        if (filterMode === 'new_24h' && p.ageBucket !== '<24h') return false;
        if (filterMode === 'traps' && p.verdict !== 'Paper FDV Trap') return false;
        if (dexFilter !== 'all' && p.dexId !== dexFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (
            p.name.toLowerCase().includes(q) ||
            p.address.toLowerCase().includes(q) ||
            p.dexId.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.survivalScore - a.survivalScore);
  }, [bundle, filterMode, dexFilter, searchQuery]);

  const activePool: EnrichedPool | null = useMemo(() => {
    if (!bundle || bundle.pools.length === 0) return null;
    if (selectedAddress) {
      const exact = bundle.pools.find((p) => p.address === selectedAddress);
      if (exact) return exact;
    }
    return filteredPools[0] ?? bundle.pools[0];
  }, [bundle, selectedAddress, filteredPools]);

  const analystBrief = useMemo(() => (bundle ? generateAnalystBrief(bundle) : ''), [bundle]);

  const handleForceRefresh = async () => {
    const fresh = await fetchMarketBundle(true);
    queryClient.setQueryData(['market-bundle', apiSettings.apiKey, apiSettings.tier], fresh);
  };

  const handleConnectWallet = async () => {
    setWalletError(null);
    try {
      const { address, walletName } = await connectInjectedWallet();
      setConnectedWallet(address);
      setWalletLabel(walletName);
      setWalletInput(address);
      const bal = await fetchSolBalance(address);
      setSolBalance(bal);
      if (bal !== null && bundle?.solPriceUsd) {
        const tenPctOrder = Math.max(100, Math.round(bal * bundle.solPriceUsd * 0.1));
        setOrderUsd(tenPctOrder);
      }
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection failed');
    }
  };

  const handleInspectAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalletError(null);
    const clean = walletInput.trim();
    if (!isValidSolanaAddress(clean)) {
      setWalletError('Enter a valid Base58 Solana public key (32-44 chars).');
      return;
    }
    setConnectedWallet(clean);
    setWalletLabel('Read-Only Pubkey');
    const bal = await fetchSolBalance(clean);
    setSolBalance(bal);
    if (bal !== null && bundle?.solPriceUsd && bal > 0) {
      setOrderUsd(Math.max(100, Math.round(bal * bundle.solPriceUsd * 0.1)));
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    saveApiSettings(apiSettings);
    setSettingsOpen(false);
    handleForceRefresh();
  };

  const handleCopyBrief = () => {
    navigator.clipboard.writeText(analystBrief);
    setCopiedBrief(true);
    setTimeout(() => setCopiedBrief(false), 2200);
  };

  const handleShareOnX = () => {
    const snippet = analystBrief.split('\n').slice(0, 4).join('\n');
    const url = `https://x.com/intent/tweet?text=${encodeURIComponent(snippet)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // Dedicated Writer Embed Widget View (?embed=<poolAddress>)
  if (embedPoolAddr && bundle) {
    const embedPool = bundle.pools.find((p) => p.address === embedPoolAddr) ?? bundle.pools[0];
    return (
      <div style={{ padding: 12, background: 'var(--bg-canvas)', minHeight: '100dvh' }}>
        <PoolInspector pool={embedPool} orderUsd={1000} />
        <div style={{ marginTop: 8, fontSize: '0.73rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
          Data powered by{' '}
          <a className="cg-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            CoinGecko API
          </a>
        </div>
      </div>
    );
  }

  const deepCount = bundle?.pools.filter((p) => p.verdict === 'Verified Deep Survivor').length ?? 0;
  const trapCount = bundle?.pools.filter((p) => p.verdict === 'Paper FDV Trap').length ?? 0;
  const totalTrackedReserve = bundle?.pools.reduce((s, p) => s + p.reserveUsd, 0) ?? 0;

  return (
    <div className="app-shell">
      {/* Top Navigation */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Activity size={19} />
          </div>
          <div>
            <h1 className="brand-title">SolTail Radar</h1>
            <p className="brand-sub">
              Solana Long-Tail Narrative Rotation &amp; Onchain Pool Survival Intelligence
            </p>
          </div>
        </div>

        <div className="topbar-controls">
          {bundle && (
            <div className="status-pill" title={bundle.apiTierLabel}>
              <span className={`pulse-dot ${bundle.dataSource === 'cached_snapshot' ? 'cached' : ''}`} />
              <span>{bundle.dataSource === 'live_api' ? 'Live CoinGecko Feed' : 'Verified Snapshot Cache'}</span>
              {bundle.solPriceUsd > 0 && (
                <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                  SOL {fmtUsd(bundle.solPriceUsd, false)}
                </span>
              )}
            </div>
          )}

          <button type="button" className="btn" onClick={handleForceRefresh} disabled={marketQuery.isFetching}>
            <RefreshCw size={14} />
            Refresh
          </button>

          <button type="button" className="btn" onClick={() => setSettingsOpen(true)}>
            <KeyRound size={14} />
            API Key
          </button>

          {hasInjectedSolanaWallet() && !connectedWallet && (
            <button type="button" className="btn btn-primary" onClick={handleConnectWallet}>
              <Wallet size={15} />
              Connect Solana Wallet
            </button>
          )}
        </div>
      </header>

      {/* Asymmetric Hero + Solana Wallet Liquidity Guardrail */}
      <div className="hero-split">
        <section className="panel">
          <h2 className="hero-headline">
            Separate <span className="inline-badge">Real Solana Depth</span> from Paper-FDV Illiquidity
          </h2>
          <p className="hero-lead">
            Most long-tail token dashboards rank pools by raw 24h volume or headline FDV. SolTail Radar cross-examines
            CoinGecko Onchain pool reserves, unique trader dispersion, age cohorts, and cross-sector velocity to surface
            markets with real exit liquidity.
          </p>

          <div className="kpi-strip">
            <div>
              <div className="kpi-label">Pools Audited</div>
              <div className="kpi-value">{bundle ? bundle.pools.length : '--'}</div>
              <div className="kpi-sub">Trending + Newly Launched</div>
            </div>
            <div>
              <div className="kpi-label">Verified Survivors</div>
              <div className="kpi-value" style={{ color: 'var(--accent-jade)' }}>
                {bundle ? deepCount : '--'}
              </div>
              <div className="kpi-sub">Score &ge;72 &amp; &ge;$100K depth</div>
            </div>
            <div>
              <div className="kpi-label">Paper-FDV Traps</div>
              <div className="kpi-value" style={{ color: 'var(--risk-coral)' }}>
                {bundle ? trapCount : '--'}
              </div>
              <div className="kpi-sub">&gt;$1M FDV on &lt;1.2% reserve</div>
            </div>
            <div>
              <div className="kpi-label">Tracked Pool Depth</div>
              <div className="kpi-value">{bundle ? fmtUsd(totalTrackedReserve) : '--'}</div>
              <div className="kpi-sub">Two-sided AMM liquidity</div>
            </div>
          </div>
        </section>

        <section className="panel sizing-box" aria-labelledby="wallet-sizing-heading">
          <div>
            <div className="section-header" style={{ marginBottom: 6 }}>
              <h2 id="wallet-sizing-heading" className="section-title">
                <Wallet size={16} color="var(--accent-jade)" />
                Solana Wallet &amp; Slippage Guardrail
              </h2>
              {connectedWallet && (
                <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-jade)' }}>
                  {walletLabel}: {shortAddr(connectedWallet)}
                </span>
              )}
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Connect Phantom/Solflare or inspect any Solana mainnet address to benchmark your clip size against live DEX
              pool reserves.
            </p>

            <form onSubmit={handleInspectAddress} className="input-row">
              <label htmlFor="solana-pubkey-input" style={{ position: 'absolute', left: -9999 }}>
                Solana Wallet Address
              </label>
              <input
                id="solana-pubkey-input"
                className="input-field"
                placeholder="Paste Solana address (e.g. toly.sol pubkey)..."
                value={walletInput}
                onChange={(e) => setWalletInput(e.target.value)}
              />
              <button type="submit" className="btn">
                Read SOL
              </button>
            </form>
            {walletError && (
              <div style={{ color: 'var(--risk-coral)', fontSize: '0.76rem', marginTop: 6 }}>{walletError}</div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              paddingTop: 10,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <div>
              <div className="kpi-label">Simulated Clip Size (USD)</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  id="order-size-input"
                  type="number"
                  min={50}
                  step={100}
                  className="input-field"
                  style={{ width: 130, minHeight: 34 }}
                  value={orderUsd}
                  onChange={(e) => setOrderUsd(Math.max(10, Number(e.target.value) || 0))}
                  aria-label="Simulated order size in USD"
                />
                {solBalance !== null && (
                  <span className="mono" style={{ fontSize: '0.77rem', color: 'var(--accent-jade)' }}>
                    Balance: {solBalance.toFixed(3)} SOL
                  </span>
                )}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="kpi-label">Safe Pools (&le;2% Impact)</div>
              <div className="mono" style={{ fontSize: '1.14rem', fontWeight: 700 }}>
                {bundle ? bundle.pools.filter((p) => p.maxSafeOrderUsd2PctImpact >= orderUsd).length : '--'} /{' '}
                {bundle ? bundle.pools.length : '--'}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Two-Column Core Research Studies */}
      {bundle && (
        <div className="analytics-grid">
          <NarrativeQuadrant sectors={bundle.sectors} />
          <DexSurvivalPanel pools={bundle.pools} dexSummaries={bundle.dexSummaries} />
        </div>
      )}

      {/* Long-Tail Pool Survival Scanner + Inspector Split */}
      <div className="explorer-split">
        <section className="panel" aria-labelledby="scanner-heading" aria-busy={marketQuery.isLoading}>
          <div className="section-header">
            <div>
              <h2 id="scanner-heading" className="section-title">
                Onchain Pool Survival &amp; Liquidity Trap Scanner
              </h2>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Click any pool row to load CoinGecko hourly OHLCV, trader dispersion, and iframe embed code
              </div>
            </div>
          </div>

          <div className="filter-bar">
            <div className="chip-group" role="group" aria-label="Pool verdict filter">
              {(
                [
                  ['all', 'All Pools'],
                  ['survivors', 'Verified Survivors'],
                  ['new_24h', 'New <24h Cohort'],
                  ['traps', 'Paper-FDV Traps'],
                ] as Array<[FilterMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`filter-chip ${filterMode === mode ? 'active' : ''}`}
                  onClick={() => setFilterMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select
                className="input-field"
                style={{ minHeight: 34, width: 135 }}
                value={dexFilter}
                onChange={(e) => setDexFilter(e.target.value)}
                aria-label="Filter by DEX venue"
              >
                <option value="all">All DEX Venues</option>
                {bundle?.dexSummaries.map((d) => (
                  <option key={d.dexId} value={d.dexId}>
                    {d.dexId.toUpperCase()} ({d.poolCount})
                  </option>
                ))}
              </select>

              <input
                className="input-field"
                style={{ minHeight: 34, width: 175 }}
                placeholder="Filter ticker or pool..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Filter pools by ticker or address"
              />
            </div>
          </div>

          <div className="table-wrap">
            <table className="pool-table">
              <thead>
                <tr>
                  <th>Pool / Venue</th>
                  <th className="num">Age</th>
                  <th className="num">Reserve Depth</th>
                  <th className="num">FDV Backing</th>
                  <th className="num">24h Vol</th>
                  <th className="num">24h Chg</th>
                  <th className="num">Unique Traders</th>
                  <th className="num">Survival</th>
                  <th>Structure Verdict</th>
                </tr>
              </thead>
              <tbody>
                {filteredPools.map((p) => {
                  const isSelected = activePool?.address === p.address;
                  const verdictClass =
                    p.verdict === 'Verified Deep Survivor'
                      ? 'v-survivor'
                      : p.verdict === 'Paper FDV Trap'
                        ? 'v-trap'
                        : p.verdict === 'Active Momentum'
                          ? 'v-momentum'
                          : 'v-watch';

                  return (
                    <tr
                      key={p.address}
                      className={`pool-row ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedAddress(p.address)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedAddress(p.address);
                        }
                      }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {p.dexId.toUpperCase()} &middot; {shortAddr(p.address)}
                        </div>
                      </td>
                      <td className="num mono">{fmtAge(p.ageHours)}</td>
                      <td className="num mono" style={{ fontWeight: 600 }}>
                        {fmtUsd(p.reserveUsd)}
                      </td>
                      <td
                        className="num mono"
                        style={{ color: p.liquidityToFdvPct < 1.2 ? 'var(--risk-coral)' : 'var(--text-primary)' }}
                      >
                        {p.liquidityToFdvPct.toFixed(2)}%
                      </td>
                      <td className="num mono">{fmtUsd(p.volume24hUsd)}</td>
                      <td className={`num mono ${p.priceChange.h24 >= 0 ? 'pos-text' : 'neg-text'}`}>
                        {fmtPct(p.priceChange.h24)}
                      </td>
                      <td className="num mono">{p.uniqueTraders24h.toLocaleString()}</td>
                      <td className="num mono" style={{ fontWeight: 700, color: 'var(--accent-jade)' }}>
                        {p.survivalScore}
                      </td>
                      <td>
                        <span className={`verdict-badge ${verdictClass}`}>
                          {p.verdict === 'Paper FDV Trap' && <ShieldAlert size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}
                          {p.verdict}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <PoolInspector pool={activePool} orderUsd={orderUsd} />
      </div>

      {/* Shareable Auto-Written Market Note */}
      {bundle && (
        <section className="panel" aria-labelledby="brief-heading">
          <div className="section-header">
            <div>
              <h2 id="brief-heading" className="section-title">
                Auto-Generated Solana Data Story &amp; Shareable Brief
              </h2>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Synthesized deterministically from live CoinGecko category momentum and Solana DEX survival cohorts
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn" onClick={handleCopyBrief}>
                {copiedBrief ? <Check size={14} /> : <Copy size={14} />}
                {copiedBrief ? 'Copied Brief' : 'Copy Research Note'}
              </button>
              <button type="button" className="btn btn-primary" onClick={handleShareOnX}>
                <Share2 size={14} />
                Share Data Story on X
              </button>
            </div>
          </div>
          <pre className="brief-pre">{analystBrief}</pre>
        </section>
      )}

      {/* Mandatory CoinGecko Attribution Footer */}
      <footer className="attribution-bar">
        <div>
          Market, category, and Solana onchain DEX pool data powered by{' '}
          <a className="cg-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            CoinGecko API
          </a>
          . Built for the Superteam &times; CoinGecko Long Tail Hackathon (Solana Network).
        </div>
        <div className="mono" style={{ fontSize: '0.74rem' }}>
          {bundle ? `Snapshot UTC: ${new Date(bundle.fetchedAt).toISOString().slice(0, 19)}Z` : 'Loading feed...'}
        </div>
      </footer>

      {/* Optional CoinGecko API Key Modal */}
      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="api-modal-title">
            <h3 id="api-modal-title" style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>
              CoinGecko API Configuration
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0 0 14px' }}>
              SolTail Radar works out of the box using public CoinGecko v3 endpoints with intelligent caching. Paste a
              Demo or Analyst/Pro key (stored locally in your browser only, never transmitted elsewhere) for 500 RPM
              throughput.
            </p>
            <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label htmlFor="cg-tier-select" style={{ display: 'block', fontSize: '0.78rem', marginBottom: 4 }}>
                  Endpoint Tier
                </label>
                <select
                  id="cg-tier-select"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={apiSettings.tier}
                  onChange={(e) =>
                    setApiSettings({ ...apiSettings, tier: e.target.value as ApiSettings['tier'] })
                  }
                >
                  <option value="public">Public v3 (No Key Required)</option>
                  <option value="demo">CoinGecko Demo Key (api.coingecko.com)</option>
                  <option value="pro">CoinGecko Analyst / Pro Key (pro-api.coingecko.com)</option>
                </select>
              </div>
              <div>
                <label htmlFor="cg-key-input" style={{ display: 'block', fontSize: '0.78rem', marginBottom: 4 }}>
                  API Key (Optional)
                </label>
                <input
                  id="cg-key-input"
                  type="password"
                  className="input-field"
                  style={{ width: '100%' }}
                  placeholder="CG-..."
                  value={apiSettings.apiKey}
                  onChange={(e) => setApiSettings({ ...apiSettings, apiKey: e.target.value })}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" className="btn" onClick={() => setSettingsOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save &amp; Reload Feed
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
