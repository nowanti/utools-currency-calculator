// Package the artwork with the plugin so local files and offline quotes work together.
const artwork = import.meta.glob('./currency-icons/*.svg', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

const elements = { XAU: 'Au', XAG: 'Ag', XPT: 'Pt', XPD: 'Pd' };

export function currencyIcon(code) {
  const mark = document.createElement('span');
  mark.className = 'currency-icon';
  mark.setAttribute('aria-hidden', 'true');
  const url = artwork['./currency-icons/' + code + '.svg'];
  if (url) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.src = url;
    mark.append(image);
  } else if (Object.hasOwn(elements, code)) {
    mark.dataset.metal = code;
    mark.textContent = elements[code];
  } else {
    mark.classList.add('code-icon');
    mark.textContent = code;
  }
  return mark;
}
