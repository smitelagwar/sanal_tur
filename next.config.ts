import path from "node:path";
import type { NextConfig } from "next";

const THREE_MODULE_ENTRY = path.resolve(
  process.cwd(),
  "node_modules/three/build/three.module.js",
);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "picsum.photos",
        port: "",
        pathname: "/**",
      },
    ],
  },
  output: "standalone",
  outputFileTracingIncludes: {
    "/api/**": ["./db/migrations/*.sql"],
    "/selvi/**": [
      "./public/selvi/rooms.json",
      "./public/selvi/MODELS.txt",
      "./public/selvi/LICENSE-2.0.txt",
      "./src/lib/canli-tur/selvi-8ee10db5.json",
      "./src/lib/aistudio-compat/selvi-live-a99c10d8.json",
    ],
    "/selvi-8ee10db5/**": [
      "./public/selvi-8ee10db5/rooms.json",
      "./src/lib/canli-tur/selvi-8ee10db5.json",
    ],
  },
  transpilePackages: ["motion"],
  serverExternalPackages: ["@electric-sql/pglite"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
      ...["/sanal-tur/canli/:path*", "/sanal-tur/katil/:path*"].map(
        (source) => ({
          source,
          headers: [
            {
              key: "Permissions-Policy",
              value: "camera=(), microphone=(self), geolocation=()",
            },
          ],
        }),
      ),
    ];
  },
  webpack: (config, { dev }) => {
    // Unify protected "three/src/Three.js" and standard "three" imports into a single Three.js instance.
    config.resolve = config.resolve ?? {};
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      "three/src/Three.js": THREE_MODULE_ENTRY,
    };

    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    if (dev && process.env.DISABLE_HMR === "true") {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
