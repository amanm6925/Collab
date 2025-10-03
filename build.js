// build.js
const esbuild = require("esbuild");

esbuild.build({
  entryPoints: ["content.js"],
  bundle: true,
  outfile: "dist/content.bundle.js",
  format: "iife",        // Immediately-invoked function for Chrome
  target: ["chrome110"], // or node18, whichever is closer to your runtime
  platform: "browser",
  sourcemap: true,
}).catch(() => process.exit(1));
