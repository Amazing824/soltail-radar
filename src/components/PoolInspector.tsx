import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Code2, ExternalLink } from 'lucide-react';
import type { EnrichedPool } from '../types/market';
import { fetchPoolHourlyOhlcv } from '../lib/coingecko';
import { fmtAge, fmtPct, fmtUsd, shortAddr } from '../lib/format';

interface Props {
  pool: EnrichedPool | null;
  orderUsd: number;
}

export const PoolInspector: React.FC<Props> = ({ pool, orderUsd }) => {
  const [copiedEmbed, setCopiedEmbed] = useState(false);

  const ohlcvQuery = useQuery({
    queryKey: ['pool-ohlcv', pool?.address],
    queryFn: () => (pool ? fetchPoolHourlyOhlcv(pool.address) : Promise.resolve([])),
    enabled: Boolean(pool?.address),
    staleTime: 120_000,
  });

  if (!pool) {
    return (
      <aside className="panel">
        <h2 className="section-title">Pool Microstructure Inspector</h2>
        <p style={{ color: 'var(--text-secondary)' }}>Select any Solana pool row to inspect hourly OHLCV, slippage impact, and embed code.</p>
      </aside>
    );
  }

  const candles = [...(ohlcvQuery.data ?? [])].reverse();
  const closes = candles.map((c) => c[4]).filter((v) => Number.isFinite(v) && v > 0);
  const minP = closes.length > 0 ? Math.min(...closes) : 0;
  const maxP = closes.length > 0 ? Math.max(...closes) : 1;
  const span = maxP - minP || maxP * 0.05 || 1;

  const points = closes
    .map((c, idx) => {
      const x = 10 + (idx / Math.max(1, closes.length - 1)) * 320;
      const y = 98 - ((c - minP) / span) * 82;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  // Constant-product AMM price impact estimate: orderUsd / (0.5 * reserveUsd)
  const oneSideReserve = Math.max(1, pool.reserveUsd * 0.5);
  const estimatedSlippagePct = Math.min(99.9, (orderUsd / (oneSideReserve + orderUsd)) * 100);

  const handleCopyEmbed = () => {
    const origin = window.location.origin;
    const snippet = `<iframe src="${origin}/?embed=${pool.address}" width="420" height="290" style="border:1px solid #27272a;border-radius:8px;" title="${pool.name} Live Liquidity Card (Powered by CoinGecko API)"></iframe>`;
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

      {/* Hourly OHLCV Curve or Multi-horizon Trajectory */}
      <div
        style={{
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-hairline)',
          borderRadius: 6,
          padding: '10px 12px',
          marginBottom: 12,
        }}
        aria-busy={ohlcvQuery.isLoading}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: 4 }}>
          <span>Hourly Close Trajectory (CoinGecko Onchain OHLCV)</span>
          <span className="mono">{closes.length > 0 ? `${closes.length}h bars` : 'Intraday deltas'}</span>
        </div>
        {closes.length >= 2 ? (
          <svg viewBox="0 0 340 110" width="100%" height="110" role="img" aria-label="Hourly price chart">
            <polyline
              fill="none"
              stroke="#14b886"
              strokeWidth="2"
              strokeLinejoin="round"
              points={points}
            />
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
