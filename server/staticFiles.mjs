import path from 'node:path';

const ASSET_EXT = new Set([
  '.js',
  '.css',
  '.map',
  '.json',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.txt',
]);

/** Missing hashed assets 404. Extensionless routes stay on the SPA shell. */
export function staticMissKind(urlPath) {
  const ext = path.extname(String(urlPath || '').split('?')[0]).toLowerCase();
  if (ASSET_EXT.has(ext)) return 'asset-404';
  return 'spa';
}
