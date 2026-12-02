# Design System: SolTail Radar

## 1. Visual Theme & Atmosphere
Cockpit-dense institutional research terminal (Density: 8, Variance: 6, Motion: 5). Calibrated dark slate-zinc surfaces with crisp 1px hairline divisions, asymmetric two-pane analytical splits, and zero decorative clutter. Built for Solana researchers, LP allocators, and data journalists who read market structure rather than raw tickers.

## 2. Color Palette & Roles
- **Obsidian Zinc** (`#0B0C0E`) — Primary canvas background (pure `#000000` is strictly banned)
- **Elevated Graphite** (`#121418`) — Panel and analytical module surface
- **Subtle Slate** (`#181B20`) — Interactive row hover and control surface
- **Alabaster Ink** (`#F4F4F5`) — Primary headline and metric readout text
- **Muted Pewter** (`#9499A3`) — Secondary analytical labels and prose
- **Hairline Divider** (`rgba(255, 255, 255, 0.08)`) — Structural 1px borders
- **Signal Jade** (`#14B886`) — Single primary accent for active states, focus rings, and survivor signals (saturation < 80%, zero neon glow)
- **Semantic Risk Amber / Coral** (`#D97706` / `#E11D48`) — Strictly reserved for liquidity-trap warnings and negative drawdowns

## 3. Typography Rules
- **Display & UI Sans:** `Outfit` — Tight tracking (`-0.02em`), weight-driven hierarchy
- **Numeric & Onchain Mono:** `JetBrains Mono` — Mandatory for all prices, FDV, liquidity depths, pool ages, addresses, and percentages (`font-variant-numeric: tabular-nums`)
- **Banned:** `Inter`, serif fonts, emojis, gradient headers

## 4. Component Stylings
- **Buttons:** Flat crisp 6px radius, tactile `-1px` active press, clear keyboard focus ring in `#14B886`, minimum `40px` touch target
- **Analytical Panels:** Hairline `1px` borders instead of drop-shadow cards; asymmetric 7:5 and 8:4 CSS Grid splits
- **Tables:** Semantic `<table>` with sticky headers, right-aligned monospace numerics, inline liquidity bar micro-visualizations
- **Loading States:** Dimension-matched shimmer skeletons (`aria-busy="true"`)

## 5. Anti-Patterns (Banned)
- No emojis anywhere in UI copy
- No purple/blue neon glows or gradients
- No fabricated metrics — 100% live CoinGecko API & verified cached snapshots with timestamps
- Mandatory CoinGecko attribution wherever market data is rendered
