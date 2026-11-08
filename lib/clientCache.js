'use client';

const cache = new Map();
const MAX_CLIENT_CACHE_ENTRIES = 80;

export function getClientCache(key, { maxAge } = {}) {
  if (!key) return null;
  const entry = cache.get(key);
  if (!entry) return null;

  const age = Date.now() - entry.updatedAt;
  return {
    value: entry.value,
    updatedAt: entry.updatedAt,
    isFresh: typeof maxAge !== 'number' || age <= maxAge,
  };
}

export function setClientCache(key, value) {
  if (!key) return;
  if (cache.has(key)) {
    cache.delete(key);
  }

  cache.set(key, {
    value,
    updatedAt: Date.now(),
  });

  while (cache.size > MAX_CLIENT_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    cache.delete(oldestKey);
  }
}

export function deleteClientCache(key) {
  cache.delete(key);
}

export function clearClientCachePrefix(prefix) {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
    }
  }
}

// Capture before fetching: a late response retains its original account scope.
export function getAdminCacheKey(key) {
  try {
    const user = JSON.parse(window.localStorage.getItem('adminUser') || 'null');
    if (!user?.id || !user?.role) return null;
    return key + ':account:' + JSON.stringify([user.id, user.role, [...(user.sector_access || [])].sort()]);
  } catch { return null; }
}
export function clearClientCache() { cache.clear(); }
