/**
 * Deterministic 64-bucket FNV-1a shard ID (`00`..`3f`).
 * Matches `shardBucketForId` in `packages/core/src/geo.ts`.
 */
export function shardBucketForId(id: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const bucket = (hash >>> 0) & 0x3f;
  return bucket.toString(16).padStart(2, '0');
}
