import type { NextConfig } from "next";

/**
 * `next dev` only serves its dev assets to localhost by default. So that the
 * other group members can open the site from their own devices on the same
 * network (http://<this-PC-IP>:3000), private LAN addresses are allowed, plus
 * anything listed in DEV_ALLOWED_ORIGINS (comma separated host names).
 * `npm run build && npm start` does not need this.
 */
const extraDevOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local", ...extraDevOrigins],
  // `npm run dev` only: this debugging aid makes the page wait for a dev WebSocket before it
  // starts. If a phone cannot open that socket, the page stays an empty skeleton.
  experimental: { reactDebugChannel: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
