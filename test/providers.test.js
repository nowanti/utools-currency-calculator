import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchCatalog, fetchEcb, fetchFrankfurter, mergeSnapshot } from '../src/providers.js'

const d1 = '2024-06-03'
const d2 = '2024-06-04'
const d3 = '2024-06-05'
const row = (quote, rate, date) => ({ base: 'USD', quote, rate, date })
const quote = (value, date) => ({ value, date })
const json = data => async () => Response.json(data)
const csvHeader = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE'

test('catalog preserves every entry and all fields without joining against rates', async () => {
  const rows = [
    { iso_code: '1INCH', name: '1inch', type: 'crypto', symbol: null, iso_numeric: null, custom: [1, 2] },
    { iso_code: 'DEM', name: 'Deutsche Mark', type: 'currency', symbol: 'DM', end_date: '2001-12-31' },
  ]
  assert.deepEqual(await fetchCatalog(async url => {
    assert.equal(String(url), 'https://api.frankfurter.dev/v2/currencies')
    return Response.json(rows)
  }), rows)
  for (const bad of [[], {}, [null], [rows[0], rows[0]], [{ iso_code: 'BTC' }]]) {
    await assert.rejects(fetchCatalog(json(bad)))
  }
})

test('mixed latest dates get a common historical day, keeping each observation date', async () => {
  const calls = []
  const latest = [row('1INCH', 4, d1), row('BTC', 0.1, d2), row('CNY', 7, d3)]
  const historical = [row('1INCH', 5, d2), row('BTC', 0.1, d2), row('CNY', 6.9, d2)]
  const result = await fetchFrankfurter(async url => {
    assert.equal(url.searchParams.get('base'), 'USD')
    const date = url.searchParams.get('date')
    calls.push(date)
    return Response.json(date ? historical : latest)
  })
  assert.deepEqual(calls, [null, d2])
  assert.equal(result.source, 'Frankfurter')
  assert.equal(result.base, 'USD')
  assert.equal(new Date(result.fetchedAt).toISOString(), result.fetchedAt)
  assert.deepEqual(result.rates, { '1INCH': quote(4, d1), BTC: quote(0.1, d2), CNY: quote(7, d3) })
  assert.deepEqual(result.history, { [d2]: { '1INCH': quote(5, d2), BTC: quote(0.1, d2), CNY: quote(6.9, d2) } })
})

test('historical lookup is bounded, and never relabels carried-forward rows', async () => {
  const latest = [row('BTC', 1, d3), row('ETH', 2, d2), row('SOL', 3, d1), row('GBP', 4, '2024-05-31')]
  const dates = []
  const snap = await fetchFrankfurter(async url => {
    const date = url.searchParams.get('date')
    dates.push(date)
    return Response.json(date ? [row('BTC', 1, date), row('ETH', 2, '2024-05-31')] : latest)
  })
  assert.deepEqual(dates, [null, d2, d1])
  assert.deepEqual(snap.history, { [d2]: { BTC: quote(1, d2) }, [d1]: { BTC: quote(1, d1) } })
})

test('failed historical lookup does not discard valid latest rates', async t => {
  t.mock.method(console, 'warn', () => {})
  const snap = await fetchFrankfurter(async url => url.searchParams.has('date')
    ? new Response(null, { status: 503 }) : Response.json([row('BTC', 1, d1), row('CNY', 7, d2)]))
  assert.deepEqual(snap.rates, { BTC: quote(1, d1), CNY: quote(7, d2) })
  assert.equal(snap.history, undefined)
})

test('latest rates reject wrong bases, invalid dates, non-positive rates and error payloads', async () => {
  for (const rows of [
    [], { message: 'error' }, [null], [{ ...row('GBP', 1, d1), base: 'EUR' }],
    [row('', 1, d1)], [row('GBP', 0, d1)], [row('GBP', '2', d1)], [row('GBP', 1, '2024-02-30')],
    [row('GBP', 1, '9999-01-01')],
  ]) await assert.rejects(fetchFrankfurter(json(rows)))
  await assert.rejects(fetchFrankfurter(async () => new Response(null, { status: 429 })), /HTTP 429/)
})

test('ECB reads the official data-only series by column name and validates its dimensions', async () => {
  const text = 'OBS_VALUE,TIME_PERIOD,EXR_SUFFIX,EXR_TYPE,CURRENCY_DENOM,CURRENCY,FREQ\r\n1.09,2024-06-03,A,SP00,EUR,USD,D\r\n'
  const snap = await fetchEcb(async url => {
    assert.equal(url.hostname, 'data-api.ecb.europa.eu')
    assert.equal(url.searchParams.get('detail'), 'dataonly')
    return new Response(text)
  })
  assert.equal(snap.source, 'ECB')
  assert.equal(snap.base, 'EUR')
  assert.deepEqual(snap.rates, { USD: quote(1.09, d1) })
  const line = 'EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2024-06-03,1.09'
  for (const bad of [csvHeader, '<html>Oops</html>', line.replace(',EUR,', ',USD,'),
    line.replace(',1.09', ',0'), line.replace(',1.09', ',0x42'), line.replace(d1, '2023-02-29')]) {
    await assert.rejects(fetchEcb(async () => new Response(`${csvHeader}\n${bad}`)))
  }
})

test('snapshot merge handles out-of-order refreshes, same-day corrections, omissions and history failures', () => {
  const old = { source: 'Frankfurter', base: 'USD', fetchedAt: `${d2}T00:00:00Z`,
    rates: { BTC: quote(2, d2), CNY: quote(7, d2), ETH: quote(4, d2) },
    history: { [d1]: { BTC: quote(1, d1) } } }
  const fresh = { ...old, fetchedAt: `${d3}T00:00:00Z`,
    rates: { BTC: quote(3, d2), CNY: quote(6, d1), GBP: quote(0.8, d3) } }
  delete fresh.history
  const merged = mergeSnapshot(old, fresh)
  assert.deepEqual(merged.rates, { ...old.rates, BTC: quote(3, d2), GBP: quote(0.8, d3) })
  assert.deepEqual(merged.history[d1], { ...old.history[d1], CNY: quote(6, d1) })
  assert.deepEqual(merged.history[d2].BTC, quote(3, d2))
  assert.ok(merged.history[d2].ETH)
  assert.equal(merged.fetchedAt, fresh.fetchedAt)
  assert.deepEqual(mergeSnapshot(fresh, old), merged)
  assert.equal(old.rates.BTC.value, 2)
  assert.equal(fresh.history, undefined)
  assert.throws(() => mergeSnapshot(old, { ...fresh, base: 'EUR' }), /mismatch/)
})
