import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function offlinePrecacheManifestPlugin() {
  return {
    name: "dau-offline-precache-manifest",
    apply: "build",
    writeBundle(options) {
      const outDir = options.dir ? path.resolve(options.dir) : path.resolve(__dirname, "dist");
      if (!fs.existsSync(outDir)) return;

      const urls = new Set(["/", "/index.html", "/manifest.json"]);
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
            continue;
          }
          const rel = "/" + path.relative(outDir, full).replace(/\\/g, "/");
          if (
            rel === "/sw.js" ||
            rel === "/precache-manifest.json" ||
            rel.endsWith(".map") ||
            rel.includes("/.well-known/") ||
            rel.endsWith("world-countries-50m.json")
          ) {
            continue;
          }
          if (
            /\.(js|mjs|css|woff2?|ttf|otf|ico)$/i.test(rel) ||
            /^\/icon-\d+\.png$/i.test(rel) ||
            /^\/assets\/(app-logo|default-cover|splash-layer-|world-countries-110m)/i.test(rel)
          ) {
            urls.add(rel);
          }
        }
      };

      walk(outDir);
      const manifest = {
        version: Date.now().toString(36),
        urls: Array.from(urls).sort(),
      };
      fs.writeFileSync(
        path.join(outDir, "precache-manifest.json"),
        JSON.stringify(manifest),
        "utf8"
      );
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  logLevel: "error",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react-router", "react-router-dom"],
  },
  optimizeDeps: {
    entries: ["index.html"],
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react-router-dom",
      "lucide-react",
      "three",
      "three/examples/jsm/controls/OrbitControls.js",
      "three/examples/jsm/environments/RoomEnvironment.js",
      "qrcode",
      "d3-geo",
      "topojson-client",
    ],
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
    watch: {
      ignored: [
        "**/runtime-data/**",
        "**/data-export/**",
        "**/android/**",
        "**/dist/**",
        "**/artifacts/**",
      ],
    },
  },
  build: {
    target: "es2020",
    cssCodeSplit: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("react-dom") || id.includes("react-router") || id.includes("/react/")) {
            return "vendor-react";
          }
          if (id.includes("@radix-ui")) return "vendor-radix";
          if (id.includes("pdfjs-dist")) return "vendor-pdf";
          if (id.includes("firebase")) return "vendor-firebase";
          if (id.includes("dompurify")) return "vendor-sanitize";
          if (id.includes("framer-motion")) return "vendor-motion";
          if (id.includes("lucide-react")) return "vendor-icons";
          return undefined;
        },
      },
    },
  },
  plugins: [react(), offlinePrecacheManifestPlugin()],
});