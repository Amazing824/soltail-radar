import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Code2, ExternalLink, ShieldCheck, ShieldX } from 'lucide-react';
import type { EnrichedPool } from '../types/market';
import { fetchPoolHourlyOhlcv, fetchTokenOnchainIntel } from '../lib/coingecko';
import { fmtAge, fmtPct, fmtUsd, shortAddr } from '../lib/format';

interface Props {
  pool: EnrichedPool | null;
  orderUsd: number;
}

export const PoolInspector: React.FC<Props> = ({ pool, orderUsd }) => {
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const ohlcvQuery = useQuery({
    queryKey: ['pool-ohlcv', pool?.address],
    queryFn: () => (pool ? fetchPoolHourlyOhlcv(pool.address) : Promise.resolve([])),
    enabled: Boolean(pool?.address),
    staleTime: 120_000,
  });

  const intelQuery = useQuery({
    queryKey: ['token-intel', pool?.baseMint],
    queryFn: () => (pool?.baseMint ? fetchTokenOnchainIntel(pool.baseMint) : Promise.resolve(null)),
    enabled: Boolean(pool?.baseMint),
    staleTime: 300_000,
  });

  if (!pool) {
    return (
      <aside className="panel">
        <h2 className="section-title">Pool Microstructure Inspector</h2>
        <p style={{ color: 'var(--text-secondary)' }}>
          Select any Solana pool row to inspect hourly OHLCV candlesticks, holder concentration, slippage impact, and embed code.
        </p>
      </aside>
    );
  }

  const candles = [...(ohlcvQuery.data ?? [])]
    .filter((c) => Array.isArray(c) && c.length >= 6 && c[4] > 0)
    .reverse();

  const lows = candles.map((c) => c[3]).filter((v) => v > 0);
  const highs = candles.map((c) => c[2]).filter((v) => v > 0);
  const vols = candles.map((c) => Math.max(0, c[5] || 0));

  const minP = lows.length > 0 ? Math.min(...lows) : 0;
  const maxP = highs.length > 0 ? Math.max(...highs) : 1;
  const maxV = vols.length > 0 ? Math.max(...vols, 1) : 1;
  const span = maxP - minP || maxP * 0.05 || 1;

  const activeCandle =
    hoverIdx !== null && candles[hoverIdx] ? candles[hoverIdx] : candles[candles.length - 1] ?? null;
  const intel = intelQuery.data;

  // Constant-product AMM price impact estimate: orderUsd / (0.5 * reserveUsd + orderUsd)
  const oneSideReserve = Math.max(1, pool.reserveUsd * 0.5);
  const estimatedSlippagePct = Math.min(99.9, (orderUsd / (oneSideReserve + orderUsd)) * 100);

  const handleCopyEmbed = () => {
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const snippet = `<iframe src="${baseUrl}?embed=${pool.address}" width="420" height="340" style="border:1px solid #27272a;border-radius:8px;" title="${pool.name} Live Liquidity Card (Powered by CoinGecko API)"></iframe>`;
    navigator.clipboard.writeText(snippet);
    setCopiedEmbed(true);
    setTimeout(() => setCopiedEmbed(false), 2200);
  };

  return (
    <aside className="panel" aria-label="Selected pool details">
      <div className="section-header" style={{ marginBottom: 8 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 className="section-title" style={{ fontSize: '1.08rem' }}>
              {pool.name}
            </h2>
            <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--accent-jade)' }}>
              {pool.dexId.toUpperCase()}
            </span>
          </div>
          <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Pool {shortAddr(pool.address)} &middot; Age {fmtAge(pool.ageHours)}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700 }}>
            {fmtUsd(pool.priceUsd, false)}
          </div>
          <div className={`mono ${pool.priceChange.h24 >= 0 ? 'pos-text' : 'neg-text'}`} style={{ fontSize: '0.78rem' }}>
            {fmtPct(pool.priceChange.h24)} (24h)
          </div>
        </div>
      </div>

      {/* Hourly OHLCV Candlestick + Volume Microstructure Chart */}
      <div
        style={{
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-hairline)',
          borderRadius: 6,
          padding: '10px 12px',
          marginBottom: 12,
        }}
        aria-busy={ohlcvQuery.isLoading}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
            marginBottom: 4,
          }}
        >
          <span>Hourly OHLCV &amp; Volume (CoinGecko Onchain)</span>
          <span className="mono">
            {candles.length > 0
              ? `${candles.length}h · H ${fmtUsd(maxP, false)} / L ${fmtUsd(minP, false)}`
              : 'Intraday deltas'}
          </span>
        </div>

        {activeCandle && candles.length >= 2 && (
          <div
            className="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 6,
              fontSize: '0.7rem',
              color: 'var(--text-secondary)',
              marginBottom: 4,
              flexWrap: 'wrap',
            }}
          >
            <span>{new Date(activeCandle[0] * 1000).toISOString().slice(5, 16).replace('T', ' ')}Z</span>
            <span>
              C <strong style={{ color: 'var(--text-primary)' }}>{fmtUsd(activeCandle[4], false)}</strong>
            </span>
            <span>Vol {fmtUsd(activeCandle[5] || 0)}</span>
          </div>
        )}

        {candles.length >= 2 ? (
          <svg viewBox="0 0 340 124" width="100%" height="124" role="img" aria-label="Hourly candlestick and volume chart">
            <line x1="8" y1="88" x2="332" y2="88" stroke="rgba(255,255,255,0.08)" />
            {candles.map((c, idx) => {
              const [, open, high, low, close, vol] = c;
              const slotW = 320 / candles.length;
              const cx = 10 + idx * slotW + slotW * 0.5;
              const barW = Math.max(2.2, Math.min(6.5, slotW * 0.68));
              const yHigh = 82 - ((high - minP) / span) * 70;
              const yLow = 82 - ((low - minP) / span) * 70;
              const yOpen = 82 - ((open - minP) / span) * 70;
              const yClose = 82 - ((close - minP) / span) * 70;
              const bodyTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(1.6, Math.abs(yClose - yOpen));
              const up = close >= open;
              const color = up ? '#14b886' : '#e11d48';
              const volH = Math.max(1.5, ((vol || 0) / maxV) * 28);

              return (
                <g key={c[0]} onMouseEnter={() => setHoverIdx(idx)} style={{ cursor: 'crosshair' }}>
                  {hoverIdx === idx && (
                    <line x1={cx} y1={6} x2={cx} y2={120} stroke="rgba(255,255,255,0.2)" strokeDasharray="2 2" />
                  )}
                  <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.1" />
                  <rect x={cx - barW / 2} y={bodyTop} width={barW} height={bodyH} fill={color} rx="0.6" />
                  <rect
                    x={cx - barW / 2}
                    y={121 - volH}
                    width={barW}
                    height={volH}
                    fill={color}
                    fillOpacity={hoverIdx === idx ? 0.75 : 0.34}
                  />
                  <rect x={cx - slotW / 2} y={4} width={slotW} height={118} fill="transparent" />
                </g>
              );
            })}
          </svg>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, paddingTop: 4 }}>
            {(
              [
                ['5m', pool.priceChange.m5],
                ['15m', pool.priceChange.m15],
                ['1h', pool.priceChange.h1],
                ['6h', pool.priceChange.h6],
                ['24h', pool.priceChange.h24],
                ['Turn', pool.turnover24hRatio * 100],
              ] as Array<[string, number]>
            ).map(([lbl, val]) => (
              <div key={lbl} style={{ padding: '6px 8px', background: 'var(--bg-panel)', borderRadius: 4 }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{lbl}</div>
                <div className={`mono ${val >= 0 ? 'pos-text' : 'neg-text'}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                  {lbl === 'Turn' ? `${(val / 100).toFixed(1)}x` : fmtPct(val)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Slippage & Execution Guardrail */}
      <div
        style={{
          padding: '10px 12px',
          borderRadius: 6,
          background: estimatedSlippagePct > 3 ? 'var(--risk-coral-dim)' : 'var(--accent-jade-dim)',
          border: `1px solid ${estimatedSlippagePct > 3 ? 'var(--risk-coral)' : 'rgba(20,184,134,0.35)'}`,
          marginBottom: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.79rem', fontWeight: 600 }}>
          <span>Simulated {fmtUsd(orderUsd, false)} Swap Impact</span>
          <span className="mono">{estimatedSlippagePct.toFixed(2)}% slippage</span>
        </div>
        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: 3 }}>
          Max single-clip size for &le;2% AMM impact:{' '}
          <strong className="mono" style={{ color: 'var(--text-primary)' }}>
            {fmtUsd(pool.maxSafeOrderUsd2PctImpact)}
          </strong>
        </div>
      </div>

      {/* Microstructure Breakdown */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
        <div className="cohort-stat">
          <div className="kpi-label">Survival Score</div>
          <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--accent-jade)' }}>
            {pool.survivalScore} / 100
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>{pool.verdict}</div>
        </div>
        <div className="cohort-stat">
          <div className="kpi-label">Reserve / FDV</div>
          <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
            {pool.liquidityToFdvPct.toFixed(2)}%
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {fmtUsd(pool.reserveUsd)} / {fmtUsd(pool.fdvUsd)}
          </div>
        </div>
        <div className="cohort-stat">
          <div className="kpi-label">24h Trader Dispersion</div>
          <div className="mono" style={{ fontSize: '1.02rem', fontWeight: 600 }}>
            {pool.uniqueTraders24h.toLocaleString()} wallets
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {pool.txPerUniqueTrader.toFixed(1)} tx/wallet
            {pool.washSuspect ? ' (Wash risk)' : ''}
          </div>
        </div>
        <div className="cohort-stat">
          <div className="kpi-label">24h Orderflow</div>
          <div className="mono" style={{ fontSize: '1.02rem', fontWeight: 600 }}>
            {pool.buyPressurePct.toFixed(1)}% Buys
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {pool.buys24h.toLocaleString()}B / {pool.sells24h.toLocaleString()}S
          </div>
        </div>
      </div>

      {/* SPL Holder Concentration & Contract Authority Audit (CoinGecko Onchain /tokens/info) */}
      {intel && (intel.holderCount !== null || intel.top10Pct !== null || intel.gtScore !== null) && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 6,
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border-hairline)',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="kpi-label" style={{ margin: 0 }}>
              SPL Supply &amp; Authority Audit
            </span>
            {intel.gtScore !== null && (
              <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--accent-jade)', fontWeight: 600 }}>
                GT Trust {intel.gtScore}/100
              </span>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', marginBottom: 6 }}>
            <span style={{ color: 'var(--text-secondary)' }}>
              Holders:{' '}
              <strong className="mono" style={{ color: 'var(--text-primary)' }}>
                {intel.holderCount !== null ? intel.holderCount.toLocaleString() : 'N/A'}
              </strong>
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              Top-10 Whales:{' '}
              <strong
                className="mono"
                style={{
                  color:
                    intel.top10Pct !== null && intel.top10Pct > 40 ? 'var(--risk-coral)' : 'var(--text-primary)',
                }}
              >
                {intel.top10Pct !== null ? `${intel.top10Pct.toFixed(1)}%` : 'N/A'}
              </strong>
            </span>
          </div>
          {intel.top10Pct !== null && (
            <div className="bar-track" style={{ marginBottom: 8 }}>
              <div
                className="bar-fill"
                style={{
                  width: `${Math.min(100, Math.max(4, intel.top10Pct))}%`,
                  background: intel.top10Pct > 40 ? 'var(--risk-coral)' : 'var(--accent-jade)',
                }}
              />
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {intel.mintAuthorityRevoked ? (
                <ShieldCheck size={13} color="var(--accent-jade)" />
              ) : (
                <ShieldX size={13} color="var(--risk-amber)" />
              )}
              Mint Auth: {intel.mintAuthorityRevoked === null ? 'Unknown' : intel.mintAuthorityRevoked ? 'Revoked' : 'Active'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {intel.freezeAuthorityRevoked ? (
                <ShieldCheck size={13} color="var(--accent-jade)" />
              ) : (
                <ShieldX size={13} color="var(--risk-amber)" />
              )}
              Freeze Auth: {intel.freezeAuthorityRevoked === null ? 'Unknown' : intel.freezeAuthorityRevoked ? 'Revoked' : 'Active'}
            </span>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={handleCopyEmbed} style={{ flex: 1 }}>
          {copiedEmbed ? <Check size={15} /> : <Code2 size={15} />}
          {copiedEmbed ? 'Copied iframe Embed' : 'Copy Writer Embed'}
        </button>
        <a
          className="btn"
          href={`https://solscan.io/account/${pool.address}`}
          target="_blank"
          rel="noreferrer"
          style={{ textDecoration: 'none' }}
        >
          Solscan <ExternalLink size={14} />
        </a>
        <a
          className="btn"
          href={`https://www.geckoterminal.com/solana/pools/${pool.address}`}
          target="_blank"
          rel="noreferrer"
          style={{ textDecoration: 'none' }}
        >
          GeckoTerminal <ExternalLink size={14} />
        </a>
      </div>
    </aside>
  );
};
