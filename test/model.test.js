import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseQuery, quotePair, currencyName, matchesCurrency } from '../src/model.js';

const catalog = ['USD','CNY','HKD','BTC','AAVE','USDT'].map(code => ({
  iso_code: code, name: code === 'AAVE' ? 'Aave' : code,
}));

test('uTools matches copied amounts and passes them to the currency parser', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/plugin.json', import.meta.url), 'utf8'));
  const feature = manifest.features.find(item => item.code === 'currency-calculator');
  const command = feature.cmds.find(item => item.type === 'regex');
  const [, pattern, flags] = /^\/(.*)\/([a-z]*)$/.exec(command.match);
  const matcher = new RegExp(pattern, flags);
  for (const [text, amount] of [['276.43', 276.43], [' 1,234.50 ', 1234.5], ['-.5', -0.5], ['0', 0], ['42', 42]]) {
    assert.ok(matcher.test(text), text);
    assert.deepEqual(parseQuery(text, []), { amount, from: null, to: null });
  }
  for (const text of ['100 USD CNY', '.5aave to usd', '100港币兑人民币']) {
    assert.ok(matcher.test(text) && parseQuery(text, catalog), text);
  }
  for (const text of ['', 'hello', '1,23', '12.3.4', '2026-12-09', '12 34']) {
    assert.equal(matcher.test(text), false, text);
  }
});

test('launch expressions resolve aliases, joined ISO codes and four-letter assets', () => {
  for (const [text, amount, from, to] of [
    ['100 美元', 100, 'USD', null], ['１，２００港币兑人民币', 1200, 'HKD', 'CNY'],
    ['.5aave to usd', .5, 'AAVE', 'USD'], ['100usdtcny', 100, 'USDT', 'CNY'],
    ['100美金→人民币', 100, 'USD', 'CNY'], ['0', 0, null, null],
  ]) assert.deepEqual(parseQuery(text, catalog), { amount, from, to });
  for (const bad of ['bad','1NOPE','100 USD CNY HKD', '12,34元']) assert.equal(parseQuery(bad, catalog), null);
  assert.equal(currencyName(catalog[4]), 'Aave');
  assert.equal(matchesCurrency(catalog[1], 'RMB'), true);
});

const row = (value, day) => ({ value, date: '2026-12-' + day });
const primary = { source: 'Frankfurter', base: 'USD',
  rates: { CNY: row(7, '08'), BTC: row(0.00002, '07') },
  history: { '2026-12-07': { CNY: row(6.8, '07'), BTC: row(.00002, '07') } },
};
test('cross quotes choose a common source and observation date', () => {
  assert.deepEqual(quotePair([primary], 'USD','CNY'), {source:'Frankfurter',date:'2026-12-08',rate:7});
  assert.deepEqual(quotePair([primary], 'BTC','CNY'), {source:'Frankfurter',date:'2026-12-07',rate:6.8/.00002});
  assert.equal(quotePair([{ ...primary, history: {} }], 'BTC','CNY'),null);
  assert.equal(quotePair([primary], 'AAVE','CNY'),null);
});
test('newer ECB wins for a supported pair and Frankfurter wins ties', () => {
  const backup = { source:'ECB',base:'EUR',rates:{ USD:row(1.1,'09'),CNY:row(7.7,'09') } };
  assert.equal(quotePair([primary,backup],'CNY','USD').source,'ECB');
  backup.rates.USD = row(1.1,'08');
  backup.rates.CNY = row(7.7,'08');
  assert.equal(quotePair([backup,primary],'CNY','USD').source,'Frankfurter');
});

test('identity for ECB base works even though ECB omits an EUR row', () => {
  const ecb = { source: 'ECB', base: 'EUR', rates: { USD: row(1.1, '08') } };
  assert.deepEqual(quotePair([ecb], 'EUR', 'EUR'), { source:'ECB', date:'2026-12-08', rate:1 });
});
