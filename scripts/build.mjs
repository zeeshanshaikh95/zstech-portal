import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const envFile = path.join(root, '.env.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    if (!process.env[key]) process.env[key] = line.slice(index + 1).trim();
  }
}

const src = path.join(root, 'src');
const dist = path.join(root, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

cpSync(src, dist, { recursive: true });
cpSync(path.join(root, 'CNAME'), path.join(dist, 'CNAME'));
writeFileSync(path.join(dist, '.nojekyll'), '');

const vendorSource = path.join(root, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js');
if (!existsSync(vendorSource)) {
  throw new Error('Supabase JS not found. Run npm install first.');
}
const vendorDir = path.join(dist, 'assets', 'vendor');
mkdirSync(vendorDir, { recursive: true });
cpSync(vendorSource, path.join(vendorDir, 'supabase.js'));

const url = process.env.SUPABASE_URL || '';
const anonKey = process.env.SUPABASE_ANON_KEY || '';

writeFileSync(
  path.join(dist, 'assets', 'config.js'),
  `window.PORTAL_CONFIG = ${JSON.stringify({ supabaseUrl: url, supabaseAnonKey: anonKey, configured: Boolean(url && anonKey) }, null, 2)};\n`
);

console.log(`Built ${dist}${url && anonKey ? '' : ' (Supabase config missing — set SUPABASE_URL and SUPABASE_ANON_KEY)'}`);
