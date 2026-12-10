// Generate CaloriQ's checked-in vectors, PNG icons and iOS launch images. Requires Inkscape.
const { execFileSync } = require('node:child_process');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..', 'public');
const green = '#276146';
const forkKnife =
  '<path d="M164 151v77c0 28 14 47 39 47s39-19 39-47v-77M203 151v208M349 153c-35 24-52 58-52 102h52m0-102v206"/>';
const symbols = {
  add: '<path d="M256 171v170m-85-85h170"/>',
  weight:
    '<path d="M158 344h196l-18-158H176zM256 253l29-39"/><path d="M217 253a39 39 0 0 1 78 0"/>',
  scan: '<path d="M161 175v162m43-162v162m52-162v162m39-162v162m56-162v162"/>',
};
const ink = (path) =>
  `<g fill="none" stroke="#fff" stroke-width="19" stroke-linecap="round" stroke-linejoin="round">${path}</g>`;
const artwork = (radius, glyph = forkKnife) =>
  `<rect width="512" height="512" rx="${radius}" fill="${green}"/>${ink(glyph)}`;
const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${body}</svg>`;
const png = (image) =>
  execFileSync('inkscape', ['--pipe', '--export-type=png', '--export-filename=-'], {
    input: image,
  });

for (const folder of ['icons', 'splash']) mkdirSync(join(root, folder), { recursive: true });
writeFileSync(join(root, 'favicon.svg'), svg(64, artwork(108)));
writeFileSync(join(root, 'icons', 'caloriq.svg'), svg(512, artwork(108)));
for (const [name, size, radius] of [
  ['icon-192.png', 192, 108],
  ['icon-512.png', 512, 108],
  ['icon-maskable-512.png', 512, 0],
  ['apple-touch-icon.png', 180, 0],
])
  writeFileSync(join(root, 'icons', name), png(svg(size, artwork(radius))));
for (const [name, path] of Object.entries(symbols))
  writeFileSync(join(root, 'icons', `shortcut-${name}-96.png`), png(svg(96, artwork(108, path))));

for (const [theme, color] of Object.entries({ light: '#f4f6f3', dark: '#111513' })) {
  for (const [w, h] of [
    [1290, 2796],
    [1179, 2556],
    [1170, 2532],
    [1125, 2436],
    [828, 1792],
    [750, 1334],
  ]) {
    const size = Math.round(w * 0.23);
    const stamp = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/><g transform="translate(${(w - size) / 2} ${(h - size) / 2}) scale(${size / 512})">${artwork(108)}</g></svg>`;
    writeFileSync(join(root, 'splash', `${theme}-${w}x${h}.png`), png(stamp));
  }
}
