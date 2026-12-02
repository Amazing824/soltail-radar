export function fmtUsd(v: number, compact = true): string {
  if (!Number.isFinite(v) || v === 0) return '$0';
  if (compact) {
    if (Math.abs(v) >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
    if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
    if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  }
  if (Math.abs(v) < 0.0001) return `$${v.toExponential(2)}`;
  if (Math.abs(v) < 1) return `$${v.toFixed(5)}`;
  return `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

export function fmtPct(v: number): string {
  if (!Number.isFinite(v)) return '0.00%';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(2)}%`;
}

export function fmtAge(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}
