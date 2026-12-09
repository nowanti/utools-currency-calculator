import { currencyName, matchesCurrency, parseQuery, quotePair } from './model.js';
import { readCache, refreshData } from './data.js';
import { currencyIcon } from './currency-icon.js';

const $ = id => document.getElementById(id);
const rows = $('rows');
const picker = $('picker');
const search = $('search');
const options = $('options');
const preferencesKey = 'currency-calculator.preferences';
const host = window.utools;
const systemDark = matchMedia('(prefers-color-scheme: dark)');

function readPreferences() {
  try {
    return JSON.parse((host?.dbStorage ?? localStorage).getItem(preferencesKey)) || {};
  } catch { return {}; }
}
const saved = readPreferences();
const themes = { system: ['跟随系统', 'monitor'], light: ['浅色模式', 'sun'], dark: ['深色模式', 'moon'] };
let theme = Object.hasOwn(themes, saved.theme) ? saved.theme : 'system';
let favorites = Array.isArray(saved.favorites)
  ? [...new Set(saved.favorites.filter(code => typeof code === 'string'))]
  : ['CNY', 'USD', 'EUR', 'HKD', 'JPY'];
let codes = favorites.length ? [...favorites] : ['CNY'];
let from = codes.includes(saved.base) ? saved.base : codes[0];
let amountValue = typeof saved.amount === 'string' && decimalInput(saved.amount) !== null ? saved.amount : '100';
let digits = Number.isInteger(saved.digits) && saved.digits >= 0 && saved.digits <= 20 ? saved.digits : null;
let sortDirection = '';
let dragCode = null;
let data = readCache();
let byCode = new Map();
let loading = false;
let failed = false;
let pendingEntry = null;
let visibleItems = [];
let activeIndex = -1;
let toastTimer;
const resultRows = new Map();
const minorUnits = new Map();
const rateFormat = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 6 });
const integerFormat = new Intl.NumberFormat('zh-CN');

function notify(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 1800);
}
function savePreferences() {
  try {
    (host?.dbStorage ?? localStorage).setItem(preferencesKey, JSON.stringify({ favorites, theme, digits, base: saved.base, amount: saved.amount }));
  } catch { notify('偏好保存失败，本次仍然有效'); }
}
function showTheme() {
  document.documentElement.dataset.scheme = theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme;
  const [label, icon] = themes[theme];
  const button = $('theme');
  button.querySelector('span').textContent = label;
  button.querySelector('use').setAttribute('href', '#i-' + icon);
  button.title = '切换外观，当前为' + label;
  button.setAttribute('aria-label', button.title);
}
$('theme').onclick = () => {
  const sequence = ['system', 'light', 'dark'];
  theme = sequence[(sequence.indexOf(theme) + 1) % sequence.length];
  showTheme();
  savePreferences();
};
systemDark.addEventListener('change', showTheme);
showTheme();

function indexCatalog() {
  byCode = new Map(data?.catalog.map(item => [item.iso_code, item]) || []);
}
indexCatalog();

function decimalInput(value) {
  const text = value.normalize('NFKC').trim();
  if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  return text.replaceAll(',', '');
}
function fractionDigits(code) {
  if (!minorUnits.has(code)) {
    const digits = /^[A-Z]{3}$/.test(code)
      ? new Intl.NumberFormat('zh-CN', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits
      : 2;
    minorUnits.set(code, digits);
  }
  return minorUnits.get(code);
}

// Multiply the entered decimal by the model's published rate without rounding the input to a Number.
function convertedAmount(text, rate, code) {
  const [mantissa, exponent = '0'] = String(rate).split('e');
  const fractionLength = value => (value.split('.')[1] || '').length;
  const scale = fractionLength(text) + fractionLength(mantissa) - Number(exponent);
  const product = BigInt(text.replace('.', '')) * BigInt(mantissa.replace('.', ''));
  const absolute = product < 0n ? -product : product;
  const productDigits = absolute.toString().length;
  const precisionAuto = digits === null;
  const isCrypto = /crypto/i.test(byCode.get(code)?.type || '');
  const min = digits ?? (isCrypto ? 0 : fractionDigits(code));
  let places = digits ?? (isCrypto ? 8 : min);
  if (precisionAuto && absolute && scale - productDigits >= places) places = scale - productDigits + 4;
  const shift = scale - places;
  const divisor = 10n ** BigInt(Math.max(0, shift));
  const rounded = shift > 0 ? (absolute + divisor / 2n) / divisor : absolute * 10n ** BigInt(-shift);
  const fixed = rounded.toString().padStart(places + 1, '0');
  const whole = places ? fixed.slice(0, -places) : fixed;
  const fraction = places ? fixed.slice(-places).replace(/0+$/, '').padEnd(min, '0') : '';
  const decimal = fraction ? '.' + fraction : '';
  const sign = product < 0n && rounded ? '-' : '';
  return { raw: sign + whole + decimal, display: sign + integerFormat.format(BigInt(whole)) + decimal };
}

function saveWorkspace() {
  favorites = [...codes];
  saved.base = from;
  saved.amount = amountValue;
  savePreferences();
}

function paint() {
  const text = decimalInput(amountValue);
  const available = data ? codes : [];
  const quotes = new Map(available.map(code => [code, quotePair(data.snapshots, from, code)]));
  const stamps = new Set(available.filter(code => code !== from).map(code => quotes.get(code))
    .filter(Boolean).map(q => q.date + ' · ' + q.source));
  for (const [code, row] of resultRows) {
    if (!available.includes(code)) { row.remove(); resultRows.delete(code); }
  }
  available.forEach((code, index) => {
    const isBase = from === code;
    const item = byCode.get(code);
    const name = item ? currencyName(item) : code;
    const quote = quotes.get(code);
    let row = resultRows.get(code);
    if (!row) {
      row = $('row-template').content.firstElementChild.cloneNode(true);
      row.querySelector('.currency-cell').prepend(currencyIcon(code));
      row.dataset.code = code;
      resultRows.set(code, row);
    }
    if (rows.children[index] !== row) rows.insertBefore(row, rows.children[index] || null);
    row.dataset.base = String(isBase);
    row.querySelector('.currency-title b').textContent = name;
    row.querySelector('.currency-title span').textContent = name === code ? '' : code;
    const note = row.querySelector('.rate-note');
    note.textContent = isBase ? '基准币种' : quote ? '1 ' + from + ' ≈ ' + rateFormat.format(quote.rate) + ' ' + code : '暂无同源同日报价';
    if (!isBase && quote && stamps.size > 1) note.textContent += ' · ' + quote.date + ' · ' + quote.source;
    const value = row.querySelector('.money');
    const result = !isBase && text !== null && quote ? convertedAmount(text, quote.rate, code) : null;
    const display = isBase ? amountValue : result?.display || '';
    if (value.value !== display) value.value = display;
    value.placeholder = !isBase && !quote ? '暂无报价' : '—';
    value.setAttribute('aria-label', code + ' 折算金额');
    value.title = '输入金额，以' + name + '为基准换算';
    const invalid = isBase && Boolean(amountValue.trim()) && text === null;
    value.setAttribute('aria-invalid', String(invalid));
    row.querySelector('.amount-error').hidden = !invalid;
    row.dataset.copy = (isBase ? text : result?.raw) ?? '';
    const copy = row.querySelector('.copy');
    copy.disabled = !row.dataset.copy;
    copy.setAttribute('aria-label', copy.title = '复制 ' + code + ' 金额');
    const remove = row.querySelector('.remove');
    remove.disabled = codes.length < 2;
    remove.setAttribute('aria-label', remove.title = '移除 ' + code);
    const grip = row.querySelector('.grip');
    grip.disabled = codes.length < 2;
    grip.setAttribute('aria-label', grip.title = '移动 ' + code + '，可拖动或按 Alt + 上下方向键');
  });
  $('empty').hidden = available.length > 0;
  $('empty-title').textContent = failed ? '暂时无法获取汇率' : '正在读取汇率…';
  $('empty-detail').textContent = failed ? '连接网络后，点击右下角重试' : '';
  const state = !data ? (failed ? '首次获取失败' : '正在获取报价')
    : failed || !navigator.onLine ? '离线缓存'
    : loading ? '正在更新' : data.degraded ? '部分来源未更新' : '参考报价';
  const detail = stamps.size === 1 ? [...stamps][0] : stamps.size > 1 ? '按币种标注日期和来源' : '';
  $('status-text').textContent = [state, detail].filter(Boolean).join(' · ');
  $('status').dataset.warning = String(failed || !navigator.onLine || Boolean(data?.degraded));
  $('refresh').setAttribute('aria-disabled', String(loading));
  $('refresh').querySelector('span').textContent = loading ? '更新中' : failed ? '重试' : '刷新';
  search.disabled = !data;
  $('sort').disabled = !data || codes.length < 2;
  $('amount-heading').setAttribute('aria-sort', sortDirection || 'none');
  $('sort').querySelector('span').textContent = { ascending: '↑', descending: '↓' }[sortDirection] || '↕';
}

function focusAmount(code) {
  const field = resultRows.get(code)?.querySelector('.money');
  field?.focus();
  field?.select();
}

rows.oninput = event => {
  if (!event.target.matches('.money')) return;
  pendingEntry = null;
  from = event.target.closest('tr').dataset.code;
  amountValue = event.target.value;
  sortDirection = '';
  paint();
};
rows.addEventListener('change', event => {
  if (event.target.matches('.money') && decimalInput(amountValue) !== null) saveWorkspace();
});
rows.addEventListener('focusin', event => {
  if (event.target.matches('.money')) event.target.select();
});
rows.onkeydown = event => {
  const {key, target} = event;
  if (target.matches('.money') && key === 'Enter' && !event.isComposing) {
    const index = codes.indexOf(target.closest('tr').dataset.code);
    focusAmount(codes[(index + (event.shiftKey ? -1 : 1) + codes.length) % codes.length]);
    event.preventDefault();
  }
  if (target.matches('.grip') && event.altKey && ['ArrowDown', 'ArrowUp'].includes(key)) {
    const code = target.closest('tr').dataset.code;
    moveRow(code, codes[codes.indexOf(code) + (key === 'ArrowDown' ? 1 : -1)]);
    target.focus();
    event.preventDefault();
  }
};

function moveRow(code, target) {
  if (!codes.includes(code) || !codes.includes(target) || code === target) return;
  const index = codes.indexOf(target);
  codes.splice(codes.indexOf(code), 1);
  codes.splice(index, 0, code);
  sortDirection = '';
  paint();
  saveWorkspace();
}
rows.ondragstart = event => {
  if (!event.target.matches('.grip')) return;
  dragCode = event.target.closest('tr').dataset.code;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', dragCode);
};
rows.ondragover = event => {
  if (dragCode && event.target.closest('tr')) event.preventDefault();
};
rows.ondrop = event => {
  if (!dragCode) return;
  event.preventDefault();
  moveRow(dragCode, event.target.closest('tr')?.dataset.code);
  dragCode = null;
};
rows.ondragend = () => { dragCode = null; };

$('sort').onclick = () => {
  // All rows are the same amount times a positive rate. Compare rates to avoid
  // rounding or converting the user's potentially large amount to Number.
  const text = decimalInput(amountValue);
  if (text === null) { notify('请输入有效金额再排序'); return; }
  sortDirection = sortDirection === 'ascending' ? 'descending' : 'ascending';
  const factor = (text.startsWith('-') ? -1 : 1) * (sortDirection === 'ascending' ? 1 : -1);
  const rates = new Map(codes.map(code => [code, code === from ? 1 : quotePair(data.snapshots, from, code)?.rate]));
  const zero = !/[1-9]/.test(text);
  codes.sort((a, b) => {
    const x = rates.get(a), y = rates.get(b);
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return zero ? 0 : factor * (x - y);
  });
  paint();
  saveWorkspace();
};
for (let n = 0; n <= 20; n++) $('digits').add(new Option(String(n), String(n)));
$('digits').value = digits === null ? 'auto' : String(digits);
$('digits').onchange = event => {
  digits = event.target.value === 'auto' ? null : Number(event.target.value);
  paint();
  savePreferences();
};
function highlight(index, scroll = false) {
  options.children[activeIndex]?.removeAttribute('data-active');
  activeIndex = index;
  const node = options.children[index];
  if (node) {
    node.dataset.active = 'true';
    search.setAttribute('aria-activedescendant', node.id);
    if (scroll) node.scrollIntoView({ block: 'nearest' });
  } else search.removeAttribute('aria-activedescendant');
}
function listOptions(remember = false) {
  const previous = remember ? visibleItems[activeIndex]?.iso_code : null;
  const scroll = remember ? options.scrollTop : 0;
  const query = search.value.trim();
  visibleItems = (data?.catalog || []).filter(item => matchesCurrency(item, query));
  // Exact code first; in an unfiltered list put the current selections within reach.
  const rank = item => query ? Number(item.iso_code.toLowerCase() === query.toLowerCase()) : Number(codes.includes(item.iso_code));
  visibleItems.sort((a, b) => rank(b) - rank(a) || a.iso_code.localeCompare(b.iso_code));
  const fragment = document.createDocumentFragment();
  visibleItems.forEach((item, i) => {
    const node = $('option-template').content.firstElementChild.cloneNode(true);
    node.prepend(currencyIcon(item.iso_code));
    node.id = 'currency-option-' + i;
    node.dataset.index = String(i);
    node.setAttribute('aria-selected', String(codes.includes(item.iso_code)));
    node.querySelector('b').textContent = item.iso_code;
    node.querySelector('.option-name').textContent = currencyName(item);
    node.querySelector('.option-action').textContent = codes.includes(item.iso_code) ? '定位' : '添加';
    fragment.append(node);
  });
  options.replaceChildren(fragment);
  $('picker-empty').hidden = visibleItems.length > 0;
  highlight(visibleItems.length ? Math.max(0, visibleItems.findIndex(item => item.iso_code === previous)) : -1);
  options.scrollTop = scroll;
}
function closePicker() {
  picker.hidden = true;
  search.setAttribute('aria-expanded', 'false');
  search.removeAttribute('aria-activedescendant');
}
function openPicker() {
  if (!data) return;
  picker.hidden = false;
  search.setAttribute('aria-expanded', 'true');
  listOptions();
}
function chooseItem(index) {
  const code = visibleItems[index]?.iso_code;
  if (!code) return;
  pendingEntry = null;
  const exists = codes.includes(code);
  if (!exists) {
    codes.push(code);
    sortDirection = '';
    saveWorkspace();
  }
  search.value = '';
  closePicker();
  paint();
  focusAmount(code);
}
search.onfocus = search.onclick = search.oninput = openPicker;
search.onkeydown = event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') { closePicker(); return; }
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  if (picker.hidden) { openPicker(); return; }
  if (event.key === 'Enter') chooseItem(activeIndex);
  else highlight(Math.max(0, Math.min(visibleItems.length - 1, activeIndex + (event.key === 'ArrowDown' ? 1 : -1))), true);
};
options.onmousedown = event => event.preventDefault();
options.onclick = event => {
  const option = event.target.closest('.option');
  if (option) chooseItem(Number(option.dataset.index));
};
$('lookup').addEventListener('focusout', event => {
  if (!$('lookup').contains(event.relatedTarget)) closePicker();
});
document.addEventListener('pointerdown', event => {
  if (!$('lookup').contains(event.target)) closePicker();
});
document.addEventListener('keydown', event => {
  if (!search.disabled && (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') || event.key === 'F3')) {
    event.preventDefault();
    search.focus();
    search.select();
    openPicker();
  }
});
async function copyResult(value) {
  if (host?.copyText && host.copyText(value) !== false) return;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return; } catch { /* Use legacy browser clipboard below. */ }
  }
  const previous = document.activeElement;
  const field = document.createElement('textarea');
  field.value = value;
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0';
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand('copy')) throw new Error('Copy unavailable');
  } finally {
    field.remove();
    previous?.focus({ preventScroll: true });
  }
}
rows.onclick = async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const row = button.closest('tr');
  const code = row.dataset.code;
  if (button.matches('.copy')) {
    try { await copyResult(row.dataset.copy); notify('已复制 ' + code + ' 金额'); }
    catch { notify('复制失败，请检查剪贴板权限'); }
  } else if (button.matches('.remove') && codes.length > 1) {
    const index = codes.indexOf(code);
    codes.splice(index, 1);
    const next = codes[Math.min(index, codes.length - 1)];
    if (code === from) {
      from = next;
      amountValue = resultRows.get(next).dataset.copy;
    }
    paint();
    saveWorkspace();
    focusAmount(next);
  }
};
function applyEntry(text) {
  const parsed = parseQuery(text, data?.catalog || []);
  if (!parsed) return false;
  // Keep every original digit, including those beyond Number.MAX_SAFE_INTEGER.
  const token = text.normalize('NFKC').trim().match(/^[+-]?[\d,.]+/)?.[0];
  amountValue = token && decimalInput(token) !== null ? token : String(parsed.amount);
  if (parsed.from) {
    from = parsed.from;
    codes = [...new Set([...favorites, from])];
    if (parsed.to && !codes.includes(parsed.to)) codes.push(parsed.to);
  }
  sortDirection = '';
  return true;
}
async function refresh(force = false) {
  if (loading) return;
  const firstPaint = rows.childElementCount === 0;
  loading = true;
  failed = false;
  paint();
  try {
    const next = force ? await refreshData({ force: true }) : await refreshData();
    const catalogChanged = next.catalog !== data?.catalog;
    data = next;
    if (catalogChanged) indexCatalog();
    if (pendingEntry !== null) {
      if (!applyEntry(pendingEntry)) notify('未能识别换算内容，请选择币种');
      pendingEntry = null;
    }
    if (!picker.hidden && catalogChanged) listOptions(true);
  } catch { failed = true; }
  finally {
    loading = false;
    paint();
    if (firstPaint && document.activeElement === document.body) focusAmount(from);
  }
}
$('refresh').onclick = () => refresh(true);
window.addEventListener('online', () => refresh());
window.addEventListener('offline', paint);
host?.onPluginEnter?.(action => {
  pendingEntry = null;
  if (action.type === 'regex' && typeof action.payload === 'string') {
    closePicker();
    if (!applyEntry(action.payload)) pendingEntry = action.payload;
    paint();
  }
  if (pendingEntry === null && picker.hidden) focusAmount(from);
  void refresh();
});
void refresh();
