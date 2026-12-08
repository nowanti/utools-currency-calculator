// Alternate names extend the upstream catalog. They never determine membership.
const aliases = {
  CNY: ['人民币', '人民币元', 'RMB', '元'], USD: ['美元', '美金', '美刀'],
  HKD: ['港币', '港元'], TWD: ['新台币', '台币', '台幣', 'NTD'],
  JPY: ['日元', '日圆', '日币'], EUR: ['欧元'], GBP: ['英镑'],
  AUD: ['澳元', '澳币'], CAD: ['加元', '加币'], SGD: ['新加坡元', '新币'],
  KRW: ['韩元', '韩币'], CHF: ['瑞士法郎', '瑞郎'], NZD: ['新西兰元', '纽币'],
  MOP: ['澳门元', '澳门币'], CNH: ['离岸人民币'], MYR: ['马来西亚林吉特', '马币'],
  THB: ['泰铢'], VND: ['越南盾'], INR: ['印度卢比'], RUB: ['俄罗斯卢布', '卢布'],
  XAU: ['黄金', '金衡盎司黄金'], XAG: ['白银', '金衡盎司白银'],
  XPT: ['铂金'], XPD: ['钯金'], BTC: ['比特币'], ETH: ['以太币', '以太坊'],
  USDT: ['泰达币'], SOL: ['索拉纳'], LTC: ['莱特币'], DOGE: ['狗狗币'],
};
const names = new Intl.DisplayNames('zh-CN', { type: 'currency', fallback: 'none' });
const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();

export function currencyName(item) {
  const code = item.iso_code;
  return aliases[code]?.[0] ||
    (/^[A-Z]{3}$/.test(code) && names.of(code)) || item.name || code;
}

function terms(item) {
  return [item.iso_code, item.name, currencyName(item), ...(aliases[item.iso_code] || [])]
    .filter(Boolean).map(normalize);
}

export function matchesCurrency(item, query) {
  const needle = normalize(query);
  return !needle || [...terms(item), normalize(item.symbol)].some(term => term.includes(needle));
}

const parsedNames = new WeakMap();
function queryNames(catalog) {
  if (!parsedNames.has(catalog)) {
    const entries = catalog.flatMap(item => terms(item).map(name => [name, item.iso_code]));
    parsedNames.set(catalog, entries.sort((a, b) => b[0].length - a[0].length));
  }
  return parsedNames.get(catalog);
}

export function parseQuery(text, catalog) {
  const input = normalize(text);
  const match = /^([+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+))\s*(.*)$/u.exec(input);
  if (!match) return null;
  const amount = Number(match[1].replaceAll(',', ''));
  if (!Number.isFinite(amount)) return null;
  if (!match[2]) return { amount, from: null, to: null };
  const entries = queryNames(catalog);
  for (const [name, from] of entries) {
    if (!match[2].startsWith(name)) continue;
    const rest = match[2].slice(name.length).trim();
    if (!rest) return { amount, from, to: null };
    const target = rest.replace(/^(?:兑换成|兑换|换成|兑|换|转为|转|->|→|\/|to\s+)/u, '').trim();
    const found = entries.find(([token]) => token === target);
    if (found) return { amount, from, to: found[1] };
  }
  return null;
}

export function quotePair(snapshots, from, to) {
  let best = null;
  for (const snapshot of snapshots) {
    for (const table of [snapshot.rates, ...Object.values(snapshot.history || {})]) {
      const left = table[from];
      const right = table[to];
      // One unit of the table's base is always one, on either leg's quote date.
      const baseIdentity = from === snapshot.base && to === snapshot.base;
      const date = baseIdentity
        ? (left?.date ?? Object.values(table).reduce((last, row) => row.date > last ? row.date : last, ''))
        : from === snapshot.base ? right?.date : left?.date;
      if (!date || (to !== snapshot.base && right?.date !== date)) continue;
      const divisor = from === snapshot.base ? 1 : left?.value;
      const multiplier = to === snapshot.base ? 1 : right?.value;
      const rate = multiplier / divisor;
      if (!Number.isFinite(rate) || rate <= 0) continue;
      if (!best || date > best.date || (date === best.date && best.source !== 'Frankfurter' && snapshot.source === 'Frankfurter')) {
        best = { rate, date, source: snapshot.source };
      }
    }
  }
  return best;
}
