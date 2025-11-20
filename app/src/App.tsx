import { useMemo, useState } from "react";
import { clusterApiUrl } from "@solana/web3.js";
import {
  ConnectionProvider,
  WalletProvider,
  useAnchorWallet,
  useConnection,
} from "@solana/wallet-adapter-react";
import {
  WalletModalProvider,
  WalletMultiButton,
} from "@solana/wallet-adapter-react-ui";
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
} from "@solana/wallet-adapter-wallets";
import { AnchorProvider } from "@coral-xyz/anchor";

import { sayHello } from "./lib/helloClient";

function HelloContent() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  const [status, setStatus] = useState<string | null>(null);

  const provider = useMemo(() => {
    if (!wallet) return null;
    return new AnchorProvider(connection, wallet, AnchorProvider.defaultOptions());
  }, [connection, wallet]);

  const onSayHello = async () => {
    if (!provider) {
      setStatus("Connect a wallet first.");
      return;
    }

    setStatus("Sending transaction...");
    try {
      const signature = await sayHello(provider);
      setStatus(`Success! Signature: ${signature}`);
    } catch (error) {
      console.error(error);
      setStatus(
        error instanceof Error ? error.message : "Unable to send transaction"
      );
    }
  };

  return (
    <div className="card">
      <h1>Hello sol dApp World!</h1>
      <p>This dApp calls an Anchor program deployed on Solana devnet.</p>
      <div className="actions">
        <WalletMultiButton />
        <button onClick={onSayHello} disabled={!provider}>
          Send Hello
        </button>
      </div>
      {status && <p className="status">{status}</p>}
    </div>
  );
}

export default function App() {
  const network = WalletAdapterNetwork.Devnet;
  const endpoint = useMemo(() => clusterApiUrl(network), [network]);

  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter({ network }),
    ],
    [network]
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <main className="container">
            <HelloContent />
          </main>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
