import fs from 'node:fs';
import path from 'node:path';

// Local development reads the repo's single .env.local. On Vercel the variables are already set.
const env = path.join(import.meta.dirname, '../.env.local');
if (fs.existsSync(env)) process.loadEnvFile(env);

// The quick-tug and faucet routes reuse keeper/ code, so the build root is the repo.
const root = path.join(import.meta.dirname, '..');

export default {
  turbopack: { root },
  outputFileTracingRoot: root,
  images: { unoptimized: true },
};
