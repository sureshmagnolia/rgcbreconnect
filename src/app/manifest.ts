import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RGCB ReConnect",
    short_name: "ReConnect",
    description: "Independent alumni network for the Rajiv Gandhi Centre for Biotechnology",
    start_url: "/directory",
    display: "standalone",
    background_color: "#fafaf9",
    theme_color: "#1f6f67",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
