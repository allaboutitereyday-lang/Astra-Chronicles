#!/usr/bin/env node
/**
 * Builds the desktop app.
 *
 * The game needs its API routes (turns, prologue, images...), so the desktop app runs
 * the Next.js server locally instead of loading static files. This script:
 *   1. runs `next build` with ELECTRON_BUILD=true (standalone output, see next.config.mjs),
 *   2. copies public/ and .next/static into .next/standalone, as Next.js requires,
 *   3. removes anything secret that must never ship (access keys, usage, .env files),
 *   4. runs electron-builder, which copies .next/standalone into resources/app-server.
 *
 * Usage:
 *   node scripts/build-electron.cjs          build and package the Windows installer
 *   node scripts/build-electron.cjs --dir    build and package an unpacked folder (faster, for testing)
 *   node scripts/build-electron.cjs --no-package   only prepare .next/standalone
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const standalone = path.join(root, ".next", "standalone");
const args = process.argv.slice(2);

function run(cmd, env = {}) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
}

run("npx next build", { ELECTRON_BUILD: "true" });

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("next build did not produce .next/standalone/server.js; is output: 'standalone' set?");
  process.exit(1);
}

// File tracing follows the process.cwd() paths in the API routes and copies most of
// the project (sources, tests, datasets, personal files). Keep only what the server
// runs on.
const keep = new Set(["server.js", "package.json", "node_modules", ".next", "public", "data"]);
for (const entry of fs.readdirSync(standalone)) {
  if (!keep.has(entry)) fs.rmSync(path.join(standalone, entry), { recursive: true, force: true });
}

console.log("\nCopying public/ and .next/static into the standalone server...");
fs.cpSync(path.join(root, "public"), path.join(standalone, "public"), { recursive: true });
fs.cpSync(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"), { recursive: true });

// Belt and braces on top of outputFileTracingExcludes.
const mustNotShip = [
  "data/allowed_users.json",
  "data/usage_tracking.json",
  "data/cloud_saves",
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
];
for (const rel of mustNotShip) {
  const p = path.join(standalone, rel);
  if (fs.existsSync(p)) {
    fs.rmSync(p, { recursive: true, force: true });
    console.log(`removed ${rel} from the standalone server`);
  }
}
const leftover = fs.readdirSync(standalone).filter((f) => f.startsWith(".env"));
if (leftover.length) {
  console.error(`Refusing to package: ${leftover.join(", ")} found in .next/standalone`);
  process.exit(1);
}

if (args.includes("--no-package")) {
  console.log("\nStandalone server ready in .next/standalone");
  process.exit(0);
}

run(`npx electron-builder --win ${args.includes("--dir") ? "--dir" : ""}`.trim());
