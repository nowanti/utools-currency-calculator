const FRANKFURTER = 'https://api.frankfurter.dev/v2'
const ECB = 'https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A'
const DAY = 86_400_000
const HISTORY_LIMIT = 3

async function request(url, fetchImpl, timeout = 12_000) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeout) })
  if (!response.ok) throw new Error(`Upstream HTTP ${response.status} for ${url}`)
  return response
}

const nonempty = value => typeof value === 'string' && value.length > 0 && value.trim() === value

export async function fetchCatalog(fetchImpl = fetch) {
  const data = await (await request(`${FRANKFURTER}/currencies`, fetchImpl)).json()
  if (!Array.isArray(data) || !data.length ||
      data.some(row => !nonempty(row?.iso_code) || !nonempty(row.name)) ||
      new Set(data.map(row => row.iso_code)).size !== data.length) {
    throw new Error('Invalid Frankfurter currency catalog')
  }
  return data
}

function addRate(rates, code, value, date, today) {
  const timestamp = Date.parse(date)
  if (!nonempty(code) || !Number.isFinite(value) || value <= 0 ||
      typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date ||
      date > today) throw new Error('Invalid currency, rate or observation date')
  if (!rates.has(code) || date >= rates.get(code).date) rates.set(code, { value, date })
}

async function frankfurterRates(fetchImpl, date, timeout) {
  const url = new URL(`${FRANKFURTER}/rates`)
  url.searchParams.set('base', 'USD')
  if (date) url.searchParams.set('date', date)
  const rows = await (await request(url, fetchImpl, timeout)).json()
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty Frankfurter rates')
  const rates = new Map()
  const today = new Date().toISOString().slice(0, 10)
  for (const row of rows) {
    if (row?.base !== 'USD') throw new Error('Unexpected Frankfurter base')
    addRate(rates, row.quote, row.rate, row.date, today)
  }
  // A historical request can carry forward observations from a different date.
  return Object.fromEntries([...rates].filter(([, rate]) => !date || rate.date === date))
}

export async function fetchFrankfurter(fetchImpl = fetch) {
  const deadline = Date.now() + 13_000
  const rates = await frankfurterRates(fetchImpl)
  const snapshot = { source: 'Frankfurter', base: 'USD', fetchedAt: new Date().toISOString(), rates }
  const dates = [...new Set(Object.values(rates).map(rate => rate.date))].sort().reverse()
  const codes = Object.keys(rates)
  // One supplementary request in the usual two-day case. Bound both age and requests.
  for (const date of dates.slice(1, 3)) {
    const remaining = deadline - Date.now()
    if (remaining <= 0 || Date.parse(dates[0]) - Date.parse(date) > 7 * DAY) break
    try {
      const table = await frankfurterRates(fetchImpl, date, Math.min(remaining, 6_000))
      if (!Object.keys(table).length) continue
      snapshot.history ??= {}
      snapshot.history[date] = table
      if (codes.every(code => Object.hasOwn(table, code))) break
    } catch (error) {
      console.warn('Frankfurter historical rates unavailable', date, error.message)
      break
    }
  }
  return snapshot
}

export async function fetchEcb(fetchImpl = fetch) {
  const url = new URL(ECB)
  // Restrict the daily series to recent publications (excludes long-retired currencies).
  url.search = new URLSearchParams({
    format: 'csvdata', detail: 'dataonly', lastNObservations: '1',
    startPeriod: new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10),
  })
  const csv = await (await request(url, fetchImpl)).text()
  const [header, ...lines] = csv.trim().split(/\r?\n/)
  // The dataonly projection contains machine codes, dates and numbers only.
  const columns = header.split(',')
  const fields = ['FREQ', 'CURRENCY', 'CURRENCY_DENOM', 'EXR_TYPE', 'EXR_SUFFIX', 'TIME_PERIOD', 'OBS_VALUE']
  if (!lines.length || !fields.every(key => columns.includes(key))) throw new Error('Invalid ECB data header or empty series')
  const indices = fields.map(key => columns.indexOf(key))
  const rates = new Map()
  const today = new Date().toISOString().slice(0, 10)
  for (const line of lines) {
    const cells = line.split(',')
    const [freq, code, base, type, suffix, date, text] = indices.map(index => cells[index])
    if (cells.length !== columns.length || freq !== 'D' || base !== 'EUR' ||
        type !== 'SP00' || suffix !== 'A' || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) {
      throw new Error('Invalid ECB daily EUR reference series')
    }
    addRate(rates, code, Number(text), date, today)
  }
  return { source: 'ECB', base: 'EUR', fetchedAt: new Date().toISOString(), rates: Object.fromEntries(rates) }
}

// Preserve usable cached observations when a source returns a partial update.
export function mergeSnapshot(prev, next) {
  if (!prev) return next
  if (!next) return prev
  if (prev.source !== next.source || prev.base !== next.base) throw new Error('Snapshot source/base mismatch')
  const [older, newer] = prev.fetchedAt <= next.fetchedAt ? [prev, next] : [next, prev]
  const rates = new Map(Object.entries(older.rates))
  for (const [code, quote] of Object.entries(newer.rates)) {
    if (!rates.has(code) || quote.date >= rates.get(code).date) rates.set(code, quote)
  }
  const result = { ...newer, rates: Object.fromEntries(rates) }
  if (result.source !== 'Frankfurter') return result
  const dates = new Set()
  for (const snapshot of [older, newer]) {
    for (const date of Object.keys(snapshot.history ?? {})) dates.add(date)
    // Today's complete table is tomorrow's common-date fallback.
    const observed = new Set(Object.values(snapshot.rates).map(quote => quote.date))
    if (observed.size === 1) dates.add([...observed][0])
  }
  const history = {}
  for (const date of [...dates].sort().reverse().slice(0, HISTORY_LIMIT)) {
    const table = new Map()
    for (const snapshot of [older, newer]) {
      for (const [code, q] of Object.entries(snapshot.history?.[date] ?? {})) table.set(code, q)
      for (const [code, q] of Object.entries(snapshot.rates)) if (q.date === date) table.set(code, q)
    }
    history[date] = Object.fromEntries(table)
  }
  if (dates.size) result.history = history
  return result
}
