import type { ReactNode } from "react";
import WalletProvider from "@/features/pvp/reown";

export default function PlayLayout({ children }: { children: ReactNode }) {
  return <WalletProvider>{children}</WalletProvider>;
}
