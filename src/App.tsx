import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowDownUp,
  Check,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  Share2,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import {
  buildPoolsCsv,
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

type FilterMode = 'all' | 'survivors' | 'new_24h' | 'traps' | 'wash';
type SortField = 'survivalScore' | 'reserveUsd' | 'liquidityToFdvPct' | 'volume24hUsd' | 'uniqueTraders24h' | 'ageHours';

export const App: React.FC = () => {
  const queryClient = useQueryClient();
  const embedPoolAddr = useMemo(() => new URLSearchParams(window.location.search).get('embed'), []);

  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [dexFilter, setDexFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('survivalScore');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [rowLimit, setRowLimit] = useState<number>(60);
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
    const dir = sortDesc ? -1 : 1;
    return bundle.pools
      .filter((p) => {
        if (filterMode === 'survivors' && p.verdict !== 'Verified Deep Survivor') return false;
        if (filterMode === 'new_24h' && p.ageBucket !== '<24h') return false;
        if (
          filterMode === 'traps' &&
          p.verdict !== 'Paper FDV Trap' &&
          p.verdict !== 'Phantom CLMM Spoof'
        )
          return false;
        if (filterMode === 'wash' && !p.washSuspect) return false;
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
      .sort((a, b) => (a[sortField] - b[sortField]) * dir);
  }, [bundle, filterMode, dexFilter, searchQuery, sortField, sortDesc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDesc((prev) => !prev);
    } else {
      setSortField(field);
      setSortDesc(true);
    }
  };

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

  const handleExportCsv = () => {
    if (!bundle) return;
    const csv = buildPoolsCsv(filteredPools);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `soltail-radar-pools-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMarkdown = () => {
    if (!bundle) return;
    const md = `# SolTail Radar — Empirical Market Brief\n\n\`\`\`text\n${analystBrief}\n\`\`\`\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `soltail-market-brief-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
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
  const trapCount =
    bundle?.pools.filter((p) => p.verdict === 'Paper FDV Trap' || p.verdict === 'Phantom CLMM Spoof').length ?? 0;
  const spoofCount = bundle?.pools.filter((p) => p.phantomSpoof).length ?? 0;
  const washCount = bundle?.pools.filter((p) => p.washSuspect).length ?? 0;
  const over1mFdvPools = bundle?.pools.filter((p) => !p.phantomSpoof && p.fdvUsd >= 1_000_000) ?? [];
  const over1mTrapPct =
    over1mFdvPools.length > 0
      ? Math.round(
          (over1mFdvPools.filter((p) => p.liquidityToFdvPct < 1.2 && p.reserveUsd < 250_000).length /
            over1mFdvPools.length) *
            100,
        )
      : 0;
  const totalTrackedReserve =
    bundle?.pools.filter((p) => !p.phantomSpoof).reduce((s, p) => s + p.reserveUsd, 0) ?? 0;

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
              <div className="kpi-label">Traps &amp; CLMM Spoofs</div>
              <div className="kpi-value" style={{ color: 'var(--risk-coral)' }}>
                {bundle ? trapCount : '--'}
              </div>
              <div className="kpi-sub">{spoofCount} CLMM spoofs quarantined</div>
            </div>
            <div>
              <div className="kpi-label">Verified Pool Depth</div>
              <div className="kpi-value">{bundle ? fmtUsd(totalTrackedReserve) : '--'}</div>
              <div className="kpi-sub">Spoof-adjusted AMM liquidity</div>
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
        <>
          <div className="findings-strip" role="region" aria-label="Empirical findings summary">
            <div className="finding-item">
              <span className="finding-tag">Finding 01 &middot; Paper-FDV Illusion</span>
              <span>
                Among <strong>{over1mFdvPools.length}</strong> Solana pools quoting &ge;$1M FDV,{' '}
                <strong style={{ color: 'var(--risk-coral)' }}>{over1mTrapPct}%</strong> hold &lt;1.2% real AMM reserve backing.
              </span>
            </div>
            <div className="finding-item">
              <span className="finding-tag">Finding 02 &middot; CLMM Spoof &amp; Wash Loops</span>
              <span>
                <strong style={{ color: 'var(--risk-coral)' }}>{spoofCount}</strong> single-sided CLMM phantom-reserve
                spoofs quarantined; <strong style={{ color: 'var(--risk-amber)' }}>{washCount}</strong> pools flag
                &ge;18 tx/wallet wash loops.
              </span>
            </div>
            <div className="finding-item">
              <span className="finding-tag">Finding 03 &middot; True Exit Depth</span>
              <span>
                Only <strong style={{ color: 'var(--accent-jade)' }}>{deepCount}</strong> of{' '}
                <strong>{bundle.pools.length}</strong> audited pools pass both &ge;72 survival score and &ge;$100K two-sided liquidity.
              </span>
            </div>
          </div>

          <div className="analytics-grid">
            <NarrativeQuadrant sectors={bundle.sectors} topCoins={bundle.topSolanaCoins} />
            <DexSurvivalPanel pools={bundle.pools} dexSummaries={bundle.dexSummaries} />
          </div>
        </>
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
                Click column headers to sort &middot; Click any pool row to inspect 36h candlesticks, SPL holder whales &amp; iframe embed
              </div>
            </div>
            <button type="button" className="btn" onClick={handleExportCsv} style={{ minHeight: 34, fontSize: '0.78rem' }}>
              <Download size={13} />
              Export CSV ({filteredPools.length})
            </button>
          </div>

          <div className="filter-bar">
            <div className="chip-group" role="group" aria-label="Pool verdict filter">
              {(
                [
                  ['all', `All (${bundle?.pools.length ?? 0})`],
                  ['survivors', `Survivors (${deepCount})`],
                  ['new_24h', 'New <24h'],
                  ['traps', `Paper-FDV Traps (${trapCount})`],
                  ['wash', `Wash Suspects (${washCount})`],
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
                  <th className="num sortable-th" onClick={() => toggleSort('ageHours')}>
                    Age <ArrowDownUp size={11} />
                  </th>
                  <th className="num sortable-th" onClick={() => toggleSort('reserveUsd')}>
                    Reserve Depth <ArrowDownUp size={11} />
                  </th>
                  <th className="num sortable-th" onClick={() => toggleSort('liquidityToFdvPct')}>
                    FDV Backing <ArrowDownUp size={11} />
                  </th>
                  <th className="num sortable-th" onClick={() => toggleSort('volume24hUsd')}>
                    24h Vol <ArrowDownUp size={11} />
                  </th>
                  <th className="num">24h Chg</th>
                  <th className="num sortable-th" onClick={() => toggleSort('uniqueTraders24h')}>
                    Unique Traders <ArrowDownUp size={11} />
                  </th>
                  <th className="num sortable-th" onClick={() => toggleSort('survivalScore')}>
                    Survival <ArrowDownUp size={11} />
                  </th>
                  <th>Structure Verdict</th>
                </tr>
              </thead>
              <tbody>
                {filteredPools.slice(0, rowLimit).map((p) => {
                  const isSelected = activePool?.address === p.address;
                  const verdictClass =
                    p.verdict === 'Verified Deep Survivor'
                      ? 'v-survivor'
                      : p.verdict === 'Paper FDV Trap' || p.verdict === 'Phantom CLMM Spoof'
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
                          {(p.verdict === 'Paper FDV Trap' || p.verdict === 'Phantom CLMM Spoof') && (
                            <ShieldAlert size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                          )}
                          {p.verdict}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredPools.length > 60 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: 12,
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
              }}
            >
              <span className="mono">
                Showing {Math.min(rowLimit, filteredPools.length)} of {filteredPools.length} matching Solana pools
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {[60, 180, 1000].map((limit) => (
                  <button
                    key={limit}
                    type="button"
                    className={`filter-chip ${rowLimit === limit ? 'active' : ''}`}
                    style={{ minHeight: 30, fontSize: '0.75rem' }}
                    onClick={() => setRowLimit(limit)}
                  >
                    {limit >= 1000 ? 'Show All' : `Top ${limit}`}
                  </button>
                ))}
              </div>
            </div>
          )}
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
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={handleDownloadMarkdown}>
                <Download size={14} />
                Download .MD
              </button>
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
