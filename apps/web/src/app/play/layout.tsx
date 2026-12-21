import type { ReactNode } from "react";
import WalletProvider from "@/features/pvp/reown";
import { PlayGate } from "@/features/pvp/PlayGate";

export default function PlayLayout({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <PlayGate>{children}</PlayGate>
    </WalletProvider>
  );
}
