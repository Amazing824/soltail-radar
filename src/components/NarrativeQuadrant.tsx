import React from 'react';
import type { NarrativeSector } from '../types/market';
import { fmtPct, fmtUsd } from '../lib/format';

interface Props {
  sectors: NarrativeSector[];
}

export const NarrativeQuadrant: React.FC<Props> = ({ sectors }) => {
  if (sectors.length === 0) {
    return (
      <section className="panel">
        <h2 className="section-title">Narrative Rotation Matrix</h2>
        <p style={{ color: 'var(--text-secondary)' }}>No sector category metrics available in current snapshot.</p>
      </section>
    );
  }

  const maxVel = Math.max(...sectors.map((s) => s.volumeToMcapPct), 10);
  const maxAbsChg = Math.max(...sectors.map((s) => Math.abs(s.change24hPct)), 5);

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
        <svg viewBox="0 0 520 190" width="100%" height="190" role="img" aria-label="Sector relative rotation plot">
          {/* Quadrant dividing lines */}
          <line x1="260" y1="14" x2="260" y2="172" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
          <line x1="24" y1="93" x2="504" y2="93" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />

          {/* Quadrant corner labels */}
          <text x="498" y="26" textAnchor="end" fill="#14b886" fontSize="10" fontFamily="JetBrains Mono">
            LEADING (+Mom / High Vel)
          </text>
          <text x="30" y="26" textAnchor="start" fill="#38bdf8" fontSize="10" fontFamily="JetBrains Mono">
            IMPROVING (+Mom / Low Vel)
          </text>
          <text x="498" y="168" textAnchor="end" fill="#d97706" fontSize="10" fontFamily="JetBrains Mono">
            WEAKENING (-Mom / High Vel)
          </text>
          <text x="30" y="168" textAnchor="start" fill="#e11d48" fontSize="10" fontFamily="JetBrains Mono">
            LAGGING (-Mom / Low Vel)
          </text>

          {sectors.map((s) => {
            const xNorm = Math.min(1, Math.max(0.04, s.volumeToMcapPct / (maxVel * 1.1)));
            const yNorm = Math.min(0.92, Math.max(-0.92, s.change24hPct / (maxAbsChg * 1.15)));
            const cx = 36 + xNorm * 452;
            const cy = 93 - yNorm * 72;
            const dotColor =
              s.quadrant === 'Leading'
                ? '#14b886'
                : s.quadrant === 'Improving'
                  ? '#38bdf8'
                  : s.quadrant === 'Weakening'
                    ? '#d97706'
                    : '#e11d48';

            return (
              <g key={s.id}>
                <circle cx={cx} cy={cy} r="5.5" fill={dotColor} fillOpacity="0.88" />
                <text
                  x={cx + 8}
                  y={cy + 3.5}
                  fill="#f4f4f5"
                  fontSize="10.5"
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
    </section>
  );
};
