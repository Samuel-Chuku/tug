import fs from 'node:fs';
import path from 'node:path';

// Local development reads the repo's single .env.local. On Vercel the variables are already set.
const env = path.join(import.meta.dirname, '../.env.local');
if (fs.existsSync(env)) process.loadEnvFile(env);

export default {
  turbopack: { root: import.meta.dirname },
  images: { unoptimized: true },
};
