import { fetchCatalog, fetchFrankfurter, fetchEcb, mergeSnapshot } from './providers.js';

const cacheKey = 'currency-calculator.rates.v1';
const refreshAfter = 60 * 60 * 1000;
let current = null;
let pending = null;

function validCatalog(catalog) {
  return Array.isArray(catalog) && catalog.length > 0 && catalog.every(
    item => item && typeof item.iso_code === 'string' && typeof item.name === 'string'
  );
}

function validSnapshot(snapshot) {
  if (!snapshot || !['Frankfurter', 'ECB'].includes(snapshot.source) || !snapshot.base) return false;
  const tables = [snapshot.rates, ...Object.values(snapshot.history || {})];
  return tables.every(table => table && typeof table === 'object' && Object.keys(table).length > 0 &&
    Object.values(table).every(row => row && Number.isFinite(row.value) && row.value > 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(row.date)));
}

function validData(data) {
  return data && validCatalog(data.catalog) && Array.isArray(data.snapshots) &&
    data.snapshots.length > 0 && data.snapshots.every(validSnapshot);
}

export function readCache() {
  if (current) return current;
  try {
    const raw = window.currencyCalculatorCache ? window.currencyCalculatorCache.read() : localStorage.getItem(cacheKey);
    const saved = JSON.parse(raw);
    if (validData(saved)) current = saved;
  } catch { /* No usable cache yet. */ }
  return current;
}

function storeCache(data) {
  current = data;
  try {
    const raw = JSON.stringify(data);
    if (window.currencyCalculatorCache) window.currencyCalculatorCache.write(raw);
    else localStorage.setItem(cacheKey, raw);
  } catch { /* Keep the usable in-memory snapshot while disk storage is unavailable. */ }
  return data;
}

async function loadSources(previous) {
  const [catalog, frankfurter, ecb] = await Promise.allSettled([
    fetchCatalog(), fetchFrankfurter(), fetchEcb(),
  ]);
  const fresh = [frankfurter, ecb].filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!fresh.length) throw new Error('汇率源暂时无法连接');
  return {
    catalog: catalog.status === 'fulfilled' ? catalog.value : previous?.catalog,
    snapshots: fresh,
    degraded: [catalog, frankfurter, ecb].some(r => r.status === 'rejected'),
  };
}

async function update(previous) {
  const data = await loadSources(previous);
  if (!validData(data)) throw new Error('未收到完整的币种和汇率数据');

  const snapshots = new Map(previous?.snapshots.map(s => [s.source, s]) || []);
  for (const next of data.snapshots) {
    const before = snapshots.get(next.source);
    snapshots.set(next.source, before ? mergeSnapshot(before, next) : next);
  }
  return storeCache({
    catalog: data.catalog,
    snapshots: [...snapshots.values()],
    checkedAt: Date.now(),
    degraded: Boolean(data.degraded),
  });
}

export async function refreshData({ force = false } = {}) {
  const previous = readCache();
  if (!force && previous && Date.now() - previous.checkedAt < (previous.degraded ? 60000 : refreshAfter)) {
    return previous;
  }
  pending ??= update(previous).finally(() => { pending = null; });
  return pending;
}
