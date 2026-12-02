interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toString(): string };
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString(): string } }>;
  disconnect?: () => Promise<void>;
}

declare global {
  interface Window {
    solana?: InjectedSolanaProvider;
    solflare?: InjectedSolanaProvider;
  }
}

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaAddress(address: string): boolean {
  return SOLANA_ADDRESS_RE.test(address.trim());
}

export function hasInjectedSolanaWallet(): boolean {
  return typeof window !== 'undefined' && Boolean(window.solana || window.solflare);
}

export async function connectInjectedWallet(): Promise<{ address: string; walletName: string }> {
  const provider = window.solana ?? window.solflare;
  if (!provider) {
    throw new Error('No injected Solana wallet detected. Install Phantom or Solflare, or paste any Solana address.');
  }
  const res = await provider.connect();
  const address = res.publicKey.toString();
  const walletName = provider.isPhantom ? 'Phantom' : provider.isSolflare ? 'Solflare' : 'Solana Wallet';
  return { address, walletName };
}

export async function fetchSolBalance(address: string): Promise<number | null> {
  const clean = address.trim();
  if (!isValidSolanaAddress(clean)) return null;

  const customRpc = (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim();
  const rpcs = [
    customRpc,
    'https://solana-rpc.publicnode.com',
    'https://api.mainnet-beta.solana.com',
  ].filter((x): x is string => Boolean(x));

  for (const rpc of rpcs) {
    try {
      const res = await fetch(rpc, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getBalance',
          params: [clean, { commitment: 'confirmed' }],
        }),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: { value?: number } };
      if (typeof json.result?.value === 'number') {
        return json.result.value / 1_000_000_000;
      }
    } catch {
      continue;
    }
  }
  return null;
}
