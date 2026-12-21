import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Last Shot",
    short_name: "Last Shot",
    description: "Head-to-head penalty shootout on Solana devnet. Test tokens only.",
    start_url: "/play",
    display: "standalone",
    background_color: "#07120f",
    theme_color: "#07120f",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
