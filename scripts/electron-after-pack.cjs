/**
 * electron-builder afterPack hook.
 *
 * electron-builder leaves node_modules folders out of extraResources, so the bundled
 * Next.js server (resources/app-server) would start without next, react or sharp.
 * Copy them in here; this runs before the installer is assembled.
 */
const fs = require("fs");
const path = require("path");

exports.default = async function afterPack(context) {
  const from = path.join(context.packager.projectDir, ".next", "standalone", "node_modules");
  const to = path.join(context.appOutDir, "resources", "app-server", "node_modules");
  if (!fs.existsSync(from)) {
    throw new Error(`${from} is missing; run node scripts/build-electron.cjs instead of electron-builder directly`);
  }
  fs.cpSync(from, to, { recursive: true });
  if (!fs.existsSync(path.join(to, "next", "package.json"))) {
    throw new Error("copying the server's node_modules failed");
  }
  console.log(`  • copied the game server's node_modules into ${path.relative(context.packager.projectDir, to)}`);
};
