import React from 'react';
import type { DexSurvivalSummary, EnrichedPool } from '../types/market';
import { fmtUsd } from '../lib/format';

interface Props {
  pools: EnrichedPool[];
  dexSummaries: DexSurvivalSummary[];
}

const AGE_BUCKETS: Array<{ key: EnrichedPool['ageBucket']; label: string; note: string }> = [
  { key: '<24h', label: '< 24 Hours (Launch)', note: 'Initial launchpad discovery' },
  { key: '1-7d', label: '1 - 7 Days (Attrition)', note: 'Post-launch mortality cliff' },
  { key: '7-30d', label: '7 - 30 Days (Retained)', note: 'Sustained two-sided depth' },
  { key: '>30d', label: '> 30 Days (Lindy)', note: 'Battle-tested liquidity' },
];

export const DexSurvivalPanel: React.FC<Props> = ({ pools, dexSummaries }) => {
  const maxReserve = Math.max(...dexSummaries.map((d) => d.totalReserveUsd), 1);

  return (
    <section className="panel" aria-labelledby="survival-heading">
      <div className="section-header">
        <div>
          <h2 id="survival-heading" className="section-title">
            Pool Age Survival &amp; Venue Depth Study
          </h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            Liquidity retention across age cohorts and Solana DEX / launchpad venues
          </div>
        </div>
        <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          network=solana
        </span>
      </div>

      <div className="cohort-grid">
        {AGE_BUCKETS.map((b) => {
          const group = pools.filter((p) => p.ageBucket === b.key && !p.phantomSpoof);
          const avgReserve =
            group.length > 0 ? group.reduce((s, p) => s + p.reserveUsd, 0) / group.length : 0;
          const deepPct =
            group.length > 0
              ? Math.round((group.filter((p) => p.reserveUsd >= 50_000).length / group.length) * 100)
              : 0;

          return (
            <div key={b.key} className="cohort-stat">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontWeight: 600, fontSize: '0.82rem' }}>{b.label}</span>
                <span className="mono" style={{ fontSize: '0.76rem', color: 'var(--accent-jade)' }}>
                  {group.length} pools
                </span>
              </div>
              <div className="mono" style={{ fontSize: '1.04rem', fontWeight: 600, marginTop: 4 }}>
                {fmtUsd(avgReserve)}{' '}
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                  avg depth
                </span>
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                {deepPct}% hold &ge;$50K real reserve &middot; {b.note}
              </div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${Math.max(4, deepPct)}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="table-wrap">
        <table className="pool-table" aria-label="Solana DEX venue comparison">
          <thead>
            <tr>
              <th>DEX / Launchpad</th>
              <th className="num">Pools</th>
              <th className="num">Total Reserve</th>
              <th className="num">Median Depth</th>
              <th className="num">Avg Score</th>
              <th className="num">Tx / Trader</th>
            </tr>
          </thead>
          <tbody>
            {dexSummaries.slice(0, 6).map((d) => (
              <tr key={d.dexId}>
                <td>
                  <div style={{ fontWeight: 600, textTransform: 'uppercase', fontSize: '0.8rem' }}>
                    {d.dexId}
                  </div>
                  <div className="bar-track" style={{ width: 90, height: 4 }}>
                    <div
                      className="bar-fill"
                      style={{ width: `${Math.max(6, (d.totalReserveUsd / maxReserve) * 100)}%` }}
                    />
                  </div>
                </td>
                <td className="num mono">{d.poolCount}</td>
                <td className="num mono">{fmtUsd(d.totalReserveUsd)}</td>
                <td className="num mono">{fmtUsd(d.medianReserveUsd)}</td>
                <td className="num mono" style={{ color: 'var(--accent-jade)', fontWeight: 600 }}>
                  {d.avgSurvivalScore}/100
                </td>
                <td className="num mono" style={{ color: 'var(--text-secondary)' }}>
                  {d.avgTxPerTrader.toFixed(1)}x
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
