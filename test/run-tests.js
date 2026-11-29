// Tests for Fit Check. Run with: npm install && npm test
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const FC = require('../src/sizechart.js');

const root = path.join(__dirname, '..');
const coreSrc = fs.readFileSync(path.join(root, 'src/sizechart.js'), 'utf8');
const contentSrc = fs.readFileSync(path.join(root, 'src/content.js'), 'utf8');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
// Values from the test page live in another JavaScript realm, so compare plain copies.
const same = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b);
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

/** Load a fixture page, run the extension on it with the given saved data, return the panel text and helpers. */
function runOn(fixture, saved) {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const w = dom.window;
  w.chrome = {
    storage: { local: { get: (key, cb) => cb(saved ? { [key]: saved } : {}) } },
    runtime: { sendMessage: () => {} },
  };
  w.CSS = w.CSS || {};
  w.CSS.escape = w.CSS.escape || ((s) => String(s).replace(/"/g, '\\"'));
  w.eval(coreSrc);
  w.eval(contentSrc);
  const host = w.document.getElementById('fit-check-extension-panel');
  const panel = host && host.shadowRoot.querySelector('.panel');
  // Panel text with a space between elements, the way it reads on screen.
  const parts = [];
  const walk = (n) => n.childNodes.forEach((ch) => {
    if (ch.nodeType === 3) parts.push(ch.nodeValue);
    else if (ch.tagName !== 'STYLE' && ch.tagName !== 'OPTION') walk(ch);
  });
  if (panel) walk(panel);
  return { w, text: parts.join(' ').replace(/\s+/g, ' '), panel };
}

console.log('Reading cells');
test('ranges, fractions and decimal commas', () => {
  assert.deepStrictEqual(FC.extractNumbers('34-36'), [34, 36]);
  assert.deepStrictEqual(FC.extractNumbers('35½'), [35.5]);
  assert.deepStrictEqual(FC.extractNumbers('29 1/2 – 31'), [29.5, 31]);
  assert.deepStrictEqual(FC.extractNumbers('86,5'), [86.5]);
});
test('a cell with both units prefers inches', () => {
  const c = FC.parseCell('34-36 in / 86-91 cm');
  assert.deepStrictEqual([c.min, c.max, c.unit], [34, 36, 'in']);
  const d = FC.parseCell('86-91cm');
  assert.deepStrictEqual([d.min, d.max, d.unit], [86, 91, 'cm']);
});
test('header names map to measurements', () => {
  assert.strictEqual(FC.identifyMeasurement('Bust (cm)').key, 'chest');
  assert.strictEqual(FC.identifyMeasurement('Hip').key, 'hips');
  assert.strictEqual(FC.identifyMeasurement('Sleeve length').key, 'sleeve');
  assert.strictEqual(FC.identifyMeasurement('Back length'), null);
  assert.strictEqual(FC.identifyMeasurement('Waist size'), null);
  assert.strictEqual(FC.identifyMeasurement('Underbust'), null);
  assert.ok(FC.identifyMeasurement('Pit to pit').flat);
});
test('size names are matched loosely', () => {
  assert.strictEqual(FC.normalizeSize('X-Large'), 'XL');
  assert.strictEqual(FC.normalizeSize('Extra Large'), 'XL');
  assert.strictEqual(FC.normalizeSize('2XL'), 'XXL');
  assert.strictEqual(FC.normalizeSize('XX-Large'), 'XXL');
  assert.strictEqual(FC.normalizeSize('Medium'), 'M');
  assert.strictEqual(FC.normalizeSize('US 6'), '6');
});

console.log('Size charts on sample pages');
test('sizes in rows, inch ranges; ignores the shipping table', () => {
  const { w } = runOn('rows-inches.html', { unit: 'in', measurements: { chest: 38 } });
  const charts = w.__fitCheck.findCharts();
  assert.strictEqual(charts.length, 1);
  const c = charts[0];
  assert.strictEqual(c.sizes.length, 5);
  same(c.keys, ['chest', 'waist', 'hips']);
  assert.strictEqual(c.type, 'body');
  same(c.sizes[2].measurements.chest.min, 37);
  assert.strictEqual(w.__fitCheck.findSelectedSize(), 'M');
});
test('sizes in columns, cm single values', () => {
  const { w } = runOn('columns-cm.html', { unit: 'cm', measurements: { chest: 35 } });
  const [c] = w.__fitCheck.findCharts();
  same(c.sizes.map((s) => s.labels[0]), ['S', 'M', 'L', 'XL']);
  assert.ok(near(c.sizes[0].measurements.chest.min, 84 / 2.54));
  assert.strictEqual(c.sourceUnit, 'cm');
  assert.strictEqual(w.__fitCheck.findSelectedSize(), 'Large');
});
test('merged headers with in and cm sub-columns', () => {
  const { w } = runOn('two-units-merged.html', { unit: 'in', measurements: { chest: 38 } });
  const [c] = w.__fitCheck.findCharts();
  assert.strictEqual(c.sizes.length, 4);
  assert.strictEqual(c.sizes[0].measurements.chest.min, 35.5);
  assert.strictEqual(c.sizes[0].measurements.waist.min, 29.5);
  assert.strictEqual(w.__fitCheck.findSelectedSize(), 'L');
});
test('garment chart measured flat is doubled and marked as garment', () => {
  const { w } = runOn('garment-flat.html', { unit: 'in', measurements: { chest: 38 } });
  const [c] = w.__fitCheck.findCharts();
  assert.strictEqual(c.type, 'garment');
  assert.strictEqual(c.sizes[1].measurements.chest.min, 41);
  same(c.keys, ['chest', 'sleeve']);
});
test('div-based pants chart with cm in each cell', () => {
  const { w } = runOn('pants-aria.html', { unit: 'in', measurements: { waist: 32 } });
  const [c] = w.__fitCheck.findCharts();
  same(c.sizes.map((s) => s.labels[0]), ['30', '32', '34', '36']);
  assert.ok(near(c.sizes[1].measurements.waist.min, 81 / 2.54));
  assert.strictEqual(w.__fitCheck.findSelectedSize(), '32');
});

console.log('Fit advice');
test('body chart: recommends the size whose range holds you', () => {
  const { text } = runOn('rows-inches.html', { unit: 'in', measurements: { chest: 38, waist: 32, hips: 39 } });
  assert.match(text, /Best size for you M/);
  assert.match(text, /Selected on the page: M/);
  assert.match(text, /Chest \/ bust Good fit/);
});
test('body chart: between sizes leans to the roomier one', () => {
  const { text } = runOn('rows-inches.html', { unit: 'in', measurements: { chest: 39.5 } });
  assert.match(text, /Best size for you L/);
  assert.match(text, /A bit tight/); // the selected M, shown below
});
test('cm chart, user saved in cm, selected Large is too big', () => {
  const user = { chest: 84 / 2.54, waist: 66 / 2.54, hips: 92 / 2.54 };
  const { text } = runOn('columns-cm.html', { unit: 'cm', measurements: user });
  assert.match(text, /Best size for you S/);
  assert.match(text, /Selected on the page: Large/);
  assert.match(text, /Too loose/);
  assert.match(text, /You: 84 cm/);
});
test('garment chart allows room to move', () => {
  const { text } = runOn('garment-flat.html', { unit: 'in', measurements: { chest: 37, sleeve: 34 } });
  // 37 in chest wants a garment of about 39 to 43 in, which is Medium (41).
  assert.match(text, /Best size for you Medium/);
  assert.match(text, /clothing’s own measurements/);
});
test('pants: right waist, inseam reported', () => {
  const { text } = runOn('pants-aria.html', { unit: 'in', measurements: { waist: 32, inseam: 32 } });
  assert.match(text, /Best size for you 32/);
  assert.match(text, /Inseam (Good fit|A bit short)/);
});

console.log('Messages');
test('no measurements saved yet', () => {
  const { text } = runOn('rows-inches.html', null);
  assert.match(text, /Add your measurements first/);
});
test('page without a size chart', () => {
  const { text } = runOn('no-chart.html', { unit: 'in', measurements: { chest: 38 } });
  assert.match(text, /couldn't find a size chart/);
});
test('chart that only lists measurements you have not saved', () => {
  const { text } = runOn('pants-aria.html', { unit: 'in', measurements: { chest: 38 } });
  assert.match(text, /none of those are in your saved measurements/);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
