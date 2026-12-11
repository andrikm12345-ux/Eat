// Generate CaloriQ's checked-in vectors, PNG icons and iOS launch images. Requires Inkscape.
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const root = join(__dirname, '..', 'public');
const brand = ['#4562B5', '#6353AF'];
const qPaths = [
  'M360 238a116 116 0 1 1-232 0a116 116 0 1 1 232 0',
  'M307 306l66 66',
  'M216 187v39c0 16 10 25 28 25s28-9 28-25v-39M244 187v105',
];
const qMark = qPaths.map((path) => `<path d="${path}"/>`).join('');
const symbols = {
  add: '<path d="M256 171v170m-85-85h170"/>',
  weight:
    '<path d="M158 344h196l-18-158H176zM256 253l29-39"/><path d="M217 253a39 39 0 0 1 78 0"/>',
  scan: '<path d="M161 175v162m43-162v162m52-162v162m39-162v162m56-162v162"/>',
};
const ink = (path) =>
  `<g fill="none" stroke="#fff" stroke-width="19" stroke-linecap="round" stroke-linejoin="round">${path}</g>`;
const artwork = (radius, glyph = qMark) =>
  `<defs><linearGradient id="brand" x2="1" y2="1"><stop stop-color="${brand[0]}"/><stop offset="1" stop-color="${brand[1]}"/></linearGradient></defs><rect width="512" height="512" rx="${radius}" fill="url(#brand)"/>${ink(glyph)}`;
const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${body}</svg>`;
const png = (image) => {
  const dir = mkdtempSync(join(tmpdir(), 'caloriq-icon-'));
  try {
    const input = join(dir, 'brand.svg');
    const output = join(dir, 'brand.png');
    writeFileSync(input, image);
    execFileSync('inkscape', [input, '--export-type=png', `--export-filename=${output}`], {
      timeout: 20_000,
    });
    return readFileSync(output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const res = join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
const androidXml = 'http://schemas.android.com/apk/res/android';
mkdirSync(join(res, 'mipmap-anydpi-v26'), { recursive: true });
writeFileSync(
  join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml'),
  `<adaptive-icon xmlns:android="${androidXml}">
  <background android:drawable="@drawable/caloriq_background" />
  <foreground android:drawable="@drawable/caloriq_foreground" />
</adaptive-icon>
`,
);
writeFileSync(
  join(res, 'drawable', 'caloriq_background.xml'),
  `<shape xmlns:android="${androidXml}">
  <gradient android:angle="315" android:startColor="${brand[0]}" android:endColor="${brand[1]}" />
</shape>
`,
);
writeFileSync(
  join(res, 'drawable', 'caloriq_foreground.xml'),
  `<vector xmlns:android="${androidXml}" android:width="108dp" android:height="108dp" android:viewportWidth="512" android:viewportHeight="512">
  <group android:pivotX="256" android:pivotY="256" android:scaleX="0.8" android:scaleY="0.8">
${qPaths.map((path) => `    <path android:pathData="${path}" android:strokeColor="#FFFFFF" android:strokeWidth="19" android:strokeLineCap="round" android:strokeLineJoin="round" />`).join('\n')}
  </group>
</vector>
`,
);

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
