"use client";

import "./polyfill";
import type { ReactNode } from "react";
import { createAppKit } from "@reown/appkit/react";
import { SolanaAdapter } from "@reown/appkit-adapter-solana/react";
import { solanaDevnet as devnet, type AppKitNetwork } from "@reown/appkit/networks";

// Only a type clash between two copies of viem inside the packages; the value is the real devnet network.
const solanaDevnet = devnet as unknown as AppKitNetwork;

// A Reown project ID is public. Create your own at https://dashboard.reown.com and allow your domains there.
// The fallback is Reown's shared example ID: it only works on localhost.
const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID || "b56e18d47c72ab683b10814fe9495694";

// Runs once, at module scope. Devnet is the only network offered.
createAppKit({
  adapters: [new SolanaAdapter()],
  networks: [solanaDevnet],
  defaultNetwork: solanaDevnet,
  projectId,
  metadata: {
    name: "Last Shot",
    description: "Penalty shootout on Solana devnet. Test tokens only.",
    url: typeof window === "undefined" ? "https://last-shot-eight.vercel.app" : window.location.origin,
    icons: ["https://last-shot-eight.vercel.app/icon.svg"],
  },
  features: { analytics: false, email: false, socials: false },
});

export default function WalletProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
