/** @type {import('next').NextConfig} */
// ELECTRON_BUILD=true builds the self-contained server the desktop app runs
// (see scripts/build-electron.cjs and electron/main.js).
const isElectronBuild = process.env.ELECTRON_BUILD === 'true';

const nextConfig = {
  ...(isElectronBuild
    ? {
        output: 'standalone',
        // Never ship access keys, usage records or synced saves inside the installer.
        outputFileTracingExcludes: {
          '*': ['./data/allowed_users.json', './data/usage_tracking.json', './data/cloud_saves/**', './.env*', './dist/**'],
        },
      }
    : {}),
  compress: true,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
