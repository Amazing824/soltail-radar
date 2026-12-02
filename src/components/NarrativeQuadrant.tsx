import React from 'react';
import type { NarrativeSector, SolanaEcosystemCoin } from '../types/market';
import { fmtPct, fmtUsd } from '../lib/format';

interface Props {
  sectors: NarrativeSector[];
  topCoins?: SolanaEcosystemCoin[];
}

export const NarrativeQuadrant: React.FC<Props> = ({ sectors, topCoins = [] }) => {
  if (sectors.length === 0) {
    return (
      <section className="panel">
        <h2 className="section-title">Narrative Rotation Matrix</h2>
        <p style={{ color: 'var(--text-secondary)' }}>No sector category metrics available in current snapshot.</p>
      </section>
    );
  }

  const sortedVels = [...sectors.map((s) => s.volumeToMcapPct)].sort((a, b) => a - b);
  const midIdx = Math.floor(sortedVels.length / 2);
  const medianVel =
    sortedVels.length % 2 !== 0
      ? sortedVels[midIdx]
      : (sortedVels[midIdx - 1] + sortedVels[midIdx]) / 2;
  const minVel = Math.min(...sortedVels);
  const maxVel = Math.max(...sortedVels, medianVel + 1);
  const maxAbsChg = Math.max(...sectors.map((s) => Math.abs(s.change24hPct)), 3.5);

  // Map medianVel directly onto the x=260 quadrant divider so visual quadrants match classification 100%
  const rawNodes = sectors.map((s) => {
    let cx = 260;
    if (s.volumeToMcapPct < medianVel) {
      const spanLeft = Math.max(0.5, medianVel - minVel);
      const t = (s.volumeToMcapPct - minVel) / spanLeft;
      cx = 54 + t * 186;
    } else {
      const spanRight = Math.max(0.5, maxVel - medianVel);
      const t = Math.sqrt((s.volumeToMcapPct - medianVel) / spanRight);
      cx = 276 + t * 198;
    }
    const yNorm = Math.min(0.88, Math.max(-0.88, s.change24hPct / (maxAbsChg * 1.15)));
    const cy = 104 - yNorm * 64;
    const isRightHalf = cx >= 260;
    const nearRightEdge = cx > 365;
    const dotColor =
      s.quadrant === 'Leading'
        ? '#14b886'
        : s.quadrant === 'Improving'
          ? '#38bdf8'
          : s.quadrant === 'Weakening'
            ? '#d97706'
            : '#e11d48';
    return { s, cx, cy, labelY: Math.min(162, Math.max(42, cy)), isRightHalf, nearRightEdge, dotColor };
  });

  // Deterministic vertical collision avoidance within Left (cx < 260) and Right (cx >= 260) halves
  for (const half of [false, true]) {
    const group = rawNodes.filter((n) => n.isRightHalf === half).sort((a, b) => a.labelY - b.labelY);
    for (let i = 1; i < group.length; i++) {
      if (group[i].labelY - group[i - 1].labelY < 15) {
        group[i].labelY = group[i - 1].labelY + 15;
      }
    }
    if (group.length > 0 && group[group.length - 1].labelY > 164) {
      const overflow = group[group.length - 1].labelY - 164;
      for (let i = group.length - 1; i >= 0; i--) {
        group[i].labelY = Math.max(38, group[i].labelY - overflow);
        if (i > 0 && group[i].labelY - group[i - 1].labelY < 15) {
          group[i - 1].labelY = group[i].labelY - 15;
        }
      }
    }
  }

  return (
    <section className="panel" aria-labelledby="narrative-heading">
      <div className="section-header">
        <div>
          <h2 id="narrative-heading" className="section-title">
            Solana &amp; Cross-Sector Narrative Rotation
          </h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            24h market-cap momentum vs. volume/market-cap velocity (Relative Rotation Quadrants)
          </div>
        </div>
        <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          /coins/categories
        </span>
      </div>

      {/* SVG Relative Rotation Scatter Plot */}
      <div
        style={{
          background: 'var(--bg-canvas)',
          border: '1px solid var(--border-hairline)',
          borderRadius: 6,
          padding: '10px 12px',
          marginBottom: 12,
        }}
      >
        <svg viewBox="0 0 520 208" width="100%" height="208" role="img" aria-label="Sector relative rotation plot">
          {/* Quadrant dividing lines */}
          <line x1="260" y1="26" x2="260" y2="182" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
          <line x1="24" y1="104" x2="504" y2="104" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />

          {/* Quadrant corner labels kept strictly clear of [38..164] data band */}
          <text x="498" y="18" textAnchor="end" fill="#14b886" fontSize="9.5" fontFamily="JetBrains Mono">
            LEADING (+Mom / High Vel)
          </text>
          <text x="28" y="18" textAnchor="start" fill="#38bdf8" fontSize="9.5" fontFamily="JetBrains Mono">
            IMPROVING (+Mom / Low Vel)
          </text>
          <text x="498" y="198" textAnchor="end" fill="#d97706" fontSize="9.5" fontFamily="JetBrains Mono">
            WEAKENING (-Mom / High Vel)
          </text>
          <text x="28" y="198" textAnchor="start" fill="#e11d48" fontSize="9.5" fontFamily="JetBrains Mono">
            LAGGING (-Mom / Low Vel)
          </text>

          {rawNodes.map(({ s, cx, cy, labelY, nearRightEdge, dotColor }) => {
            const labelX = nearRightEdge ? cx - 9 : cx + 9;
            return (
              <g key={s.id}>
                <title>
                  {`${s.name}: ${fmtPct(s.change24hPct)} (24h MCap), ${s.volumeToMcapPct.toFixed(1)}% Vol/MCap`}
                </title>
                {Math.abs(labelY - cy) > 3 && (
                  <line
                    x1={cx}
                    y1={cy}
                    x2={nearRightEdge ? cx - 6 : cx + 6}
                    y2={labelY}
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.9"
                  />
                )}
                <circle cx={cx} cy={cy} r="5" fill={dotColor} fillOpacity="0.92" />
                <text
                  x={labelX}
                  y={labelY + 3.5}
                  textAnchor={nearRightEdge ? 'end' : 'start'}
                  fill="#f4f4f5"
                  fontSize="10.2"
                  fontFamily="Outfit, sans-serif"
                  fontWeight="500"
                >
                  {s.shortName}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="sector-list">
        {sectors.slice(0, 6).map((s) => (
          <div key={s.id} className="sector-row">
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{s.shortName}</div>
              <div className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                MCap {fmtUsd(s.marketCapUsd)}
              </div>
            </div>
            <div className={`mono ${s.change24hPct >= 0 ? 'pos-text' : 'neg-text'}`} style={{ fontWeight: 600 }}>
              {fmtPct(s.change24hPct)}
            </div>
            <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {s.volumeToMcapPct.toFixed(1)}% turn
            </div>
            <span className={`quadrant-tag q-${s.quadrant}`}>{s.quadrant}</span>
          </div>
        ))}
      </div>

      {topCoins.length > 0 && (
        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span className="kpi-label" style={{ margin: 0 }}>
            Solana Bellwethers
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {topCoins
              .filter((c) => !['usdt', 'usdc', 'pyusd', 'usds', 'fdusd'].includes(c.symbol.toLowerCase()))
              .slice(0, 5)
              .map((c) => {
                const chg = c.price_change_percentage_24h ?? 0;
                return (
                  <span
                    key={c.id}
                    className="mono"
                    style={{
                      fontSize: '0.73rem',
                      padding: '2px 7px',
                      borderRadius: 4,
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <strong>{c.symbol.toUpperCase()}</strong> {fmtUsd(c.current_price, false)}{' '}
                    <span className={chg >= 0 ? 'pos-text' : 'neg-text'}>{fmtPct(chg)}</span>
                  </span>
                );
              })}
          </div>
        </div>
      )}
    </section>
  );
};
