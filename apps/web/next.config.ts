import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@last-shot/game-rules", "@last-shot/chain-client"],
  reactStrictMode: true,
};

export default config;
