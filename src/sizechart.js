/*
 * Fit Check: size chart reading and fit logic.
 *
 * Everything in this file is plain logic with no browser APIs, so it can be
 * tested in Node. The page script (content.js) turns tables on the page into
 * grids of text and hands them to parseGrid(). All measurements are kept in
 * inches internally; centimetres are converted on the way in and out.
 */
(function (root) {
  'use strict';

  const CM_PER_IN = 2.54;

  // kind: 'circ' = around the body, 'width' = straight across, 'length' = along a limb.
  // Order matters: more specific names are checked first.
  const MEASUREMENTS = [
    { key: 'sleeve', label: 'Sleeve', kind: 'length', weight: 0.6, patterns: [/sleeve/, /arm length/] },
    { key: 'inseam', label: 'Inseam', kind: 'length', weight: 0.8, patterns: [/inseam/, /inside leg/, /inner leg/, /leg length/] },
    { key: 'neck', label: 'Neck', kind: 'circ', weight: 0.8, patterns: [/\bneck\b/, /collar/] },
    { key: 'shoulder', label: 'Shoulders', kind: 'width', weight: 0.6, patterns: [/shoulder/] },
    { key: 'chest', label: 'Chest / bust', kind: 'circ', weight: 1, patterns: [/chest/, /\bbust\b/, /pit[\s-]*to[\s-]*pit/, /\bp2p\b/] },
    { key: 'waist', label: 'Waist', kind: 'circ', weight: 1, patterns: [/waist/] },
    { key: 'hips', label: 'Hips', kind: 'circ', weight: 1, patterns: [/\bhips?\b/, /\bseat\b/] },
    { key: 'thigh', label: 'Thigh', kind: 'circ', weight: 0.6, patterns: [/thigh/] },
  ];
  const BY_KEY = {};
  MEASUREMENTS.forEach((m) => { BY_KEY[m.key] = m; });

  // Above these raw values a column is almost certainly in centimetres.
  const CM_THRESHOLD = { chest: 60, waist: 50, hips: 60, thigh: 40, neck: 25, shoulder: 28, sleeve: 50, inseam: 45 };

  // Comfortable room (garment minus body, in inches) when a chart lists
  // garment measurements rather than body measurements.
  const GARMENT_EASE = {
    chest: [2, 6], waist: [0, 2], hips: [1, 4], thigh: [1, 4], neck: [0, 1], shoulder: [-0.5, 1],
  };

  function clean(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  }

  /** Which measurement does a header like "Chest (in)" describe? */
  function identifyMeasurement(text) {
    const t = clean(text).toLowerCase();
    if (!t || t.length > 60) return null;
    if (/under[\s-]*bust/.test(t)) return null;
    // "Waist size" or "Chest size" names the size label column, not a measurement.
    if (/\bsizes?\b/.test(t)) return null;
    for (const m of MEASUREMENTS) {
      if (m.patterns.some((p) => p.test(t))) {
        // "Length (shoulder to hem)" or "Back length" is a garment length we don't track.
        if (/length/.test(t) && m.kind !== 'length') return null;
        const flat = m.kind === 'circ' &&
          /\bflat\b|pit[\s-]*to[\s-]*pit|\bp2p\b|\bhalf\b|½|1\/2|\bacross\b|\bwidth\b/.test(t);
        return { key: m.key, flat };
      }
    }
    return null;
  }

  /** Unit named in a short label such as a column header: 'in', 'cm', 'both' or null. */
  function unitOfLabel(text) {
    const t = ' ' + clean(text).toLowerCase() + ' ';
    const cm = /(\d|\b)(cm|cms|centimet(er|re)s?)\b/.test(t);
    const inch = /(\d|\b)(in|ins|inch|inches)\b/.test(t) || /["”″]/.test(t);
    if (cm && inch) return 'both';
    return cm ? 'cm' : inch ? 'in' : null;
  }

  /** Unit named in longer text, where the word "in" is too common to count. */
  function unitOfContext(text) {
    const t = clean(text).toLowerCase();
    const cm = /\b(cm|cms|centimet(er|re)s?)\b/.test(t);
    const inch = /\binch(es)?\b|\(\s*in\.?\s*\)|\d\s*in\b\.?|\d\s*["”″]/.test(t);
    if (cm && inch) return 'both';
    return cm ? 'cm' : inch ? 'in' : null;
  }

  const UNICODE_FRACTIONS = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };

  /** All numbers in a cell, with "34 1/2", "34½" and "86,5" handled. */
  function extractNumbers(text) {
    let t = String(text);
    t = t.replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (m) => ' ' + UNICODE_FRACTIONS[m]);
    t = t.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
    t = t.replace(/(\d+)(?:\s+|-)(\d{1,2})\/(\d{1,2})(?!\d)/g, (m, a, b, c) => {
      const num = Number(b);
      const den = Number(c);
      return num < den && den > 0 ? String(Number(a) + num / den) : m;
    });
    const found = t.match(/\d+(?:\.\d+)?/g) || [];
    return found.map(Number).filter((n) => n > 0 && n < 400);
  }

  function rangeFromNumbers(nums) {
    if (!nums.length) return null;
    if (nums.length === 1) return { min: nums[0], max: nums[0] };
    return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]) };
  }

  /**
   * Read one cell. Returns { min, max, unit } in the cell's own units, where
   * unit is set only if the cell itself says it. Cells like
   * "34-36 in / 86-91 cm" prefer the inch part.
   */
  function parseCell(text) {
    const t = clean(text);
    if (!t || !/\d/.test(t)) return null;
    const groups = [];
    const re = /((?:\d[\d.,\s½¼¾⅛⅜⅝⅞\/–—-]*\d|\d)[½¼¾⅛⅜⅝⅞]?)\s*(cms?|centimet(?:er|re)s?|inch(?:es)?|ins?\b|["”″])/gi;
    let m;
    while ((m = re.exec(t))) {
      const u = /^c/i.test(m[2]) ? 'cm' : 'in';
      groups.push({ text: m[1], unit: u });
    }
    if (groups.length) {
      const pick = groups.find((g) => g.unit === 'in') || groups[0];
      const r = rangeFromNumbers(extractNumbers(pick.text));
      return r ? { min: r.min, max: r.max, unit: pick.unit } : null;
    }
    const r = rangeFromNumbers(extractNumbers(t));
    return r ? { min: r.min, max: r.max, unit: null } : null;
  }

  function median(values) {
    const s = values.slice().sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  }

  function transpose(grid) {
    const width = Math.max(0, ...grid.map((r) => r.length));
    const out = [];
    for (let c = 0; c < width; c++) out.push(grid.map((r) => (r[c] == null ? '' : r[c])));
    return out;
  }

  function isUnitOnlyRow(row, headerRow) {
    // Cells merged down from the header row (rowspan) don't count.
    const filled = row.filter((c, i) => c && c !== headerRow[i]);
    return filled.length > 0 && filled.every((c) => /^\(?\s*(in|ins|inch|inches|cm|cms|"|”)\s*\)?\.?$/i.test(c));
  }

  /** Read a grid assuming each size is a row and measurements are columns. */
  function readRowsAsSizes(grid, opts) {
    // Header row: the one in the first three rows that names the most measurements.
    let header = -1;
    let best = 0;
    for (let r = 0; r < Math.min(3, grid.length); r++) {
      const hits = grid[r].filter((c) => identifyMeasurement(c)).length;
      if (hits > best) { best = hits; header = r; }
    }
    if (header < 0) return null;
    let dataStart = header + 1;
    const unitRow = dataStart < grid.length && isUnitOnlyRow(grid[dataStart], grid[header]) ? grid[dataStart] : null;
    if (unitRow) dataStart++;

    const width = grid[header].length;
    const columns = [];
    const labelCols = [];
    for (let c = 0; c < width; c++) {
      const headText = clean(grid.slice(0, header + 1).map((r) => r[c]).filter((v, i, a) => v && a.indexOf(v) === i).join(' '));
      const id = identifyMeasurement(grid[header][c]) || identifyMeasurement(headText);
      if (id) {
        const unit = unitOfLabel(headText + ' ' + (unitRow ? unitRow[c] : ''));
        columns.push({ col: c, key: id.key, flat: id.flat, unit: unit === 'both' ? null : unit, header: headText });
      } else if (!labelCols.length || /\bsize|^(us|uk|eu|it|fr|de|jp|au|int|intl|mx|cn|alpha|numeric)\b/i.test(headText)) {
        // The first other column holds size names; later ones only if they look like size systems.
        labelCols.push(c);
      }
    }
    if (!columns.length || !labelCols.length) return null;

    // Read raw values, then decide each column's unit.
    const rows = [];
    for (let r = dataStart; r < grid.length; r++) {
      const row = grid[r];
      if (identifyMeasurement(row[columns[0].col]) && !/\d/.test(row[columns[0].col])) continue; // repeated header
      const labels = labelCols.map((c) => clean(row[c])).filter((v, i, a) => v && a.indexOf(v) === i && v.length <= 30);
      if (!labels.length) continue;
      const cells = columns.map((col) => parseCell(row[col.col]));
      if (!cells.some(Boolean)) continue;
      rows.push({ labels, cells });
    }
    if (rows.length < 2) return null;

    columns.forEach((col, i) => {
      if (col.unit) return;
      const cellUnits = rows.map((r) => r.cells[i] && r.cells[i].unit).filter(Boolean);
      if (cellUnits.length) { col.unit = cellUnits[0]; return; }
      if (opts.tableUnit === 'in' || opts.tableUnit === 'cm') { col.unit = opts.tableUnit; return; }
      const values = rows.map((r) => r.cells[i] && r.cells[i].max).filter(Boolean);
      const threshold = CM_THRESHOLD[col.key] / (col.flat ? 2 : 1);
      if (values.length) {
        const med = median(values);
        // Clear-cut magnitudes win over vague page text.
        if (med > threshold * 1.15) { col.unit = 'cm'; return; }
        if (med < threshold * 0.85) { col.unit = 'in'; return; }
      }
      col.unit = opts.contextUnit === 'cm' ? 'cm' : 'in';
    });

    const sizes = rows.map((r) => {
      const measurements = {};
      columns.forEach((col, i) => {
        const cell = r.cells[i];
        if (!cell || measurements[col.key]) return;
        const unit = cell.unit || col.unit;
        const factor = (unit === 'cm' ? 1 / CM_PER_IN : 1) * (col.flat ? 2 : 1);
        measurements[col.key] = { min: cell.min * factor, max: cell.max * factor };
      });
      return { labels: r.labels, measurements };
    }).filter((s) => Object.keys(s.measurements).length);

    if (sizes.length < 2) return null;
    const keys = [];
    columns.forEach((c) => { if (keys.indexOf(c.key) < 0) keys.push(c.key); });
    const units = columns.map((c) => c.unit);
    return {
      sizes,
      keys,
      sourceUnit: units.indexOf('in') >= 0 ? 'in' : 'cm',
      flat: columns.some((c) => c.flat),
      headers: columns.map((c) => c.header).join(' '),
    };
  }

  function chartType(text, flat) {
    const t = clean(text).toLowerCase();
    if (flat) return 'garment';
    const garment = /garment|product measure|item measure|actual measure|laid flat|measured flat|flat measure|clothing measure/.test(t);
    const body = /body measure|to fit|your measure|body size|fits body/.test(t);
    return garment && !body ? 'garment' : 'body';
  }

  /** For body charts with one number per size, turn the numbers into bands. */
  function addBands(chart) {
    chart.keys.forEach((key) => {
      const withKey = chart.sizes.filter((s) => s.measurements[key]);
      const allPoints = withKey.every((s) => s.measurements[key].min === s.measurements[key].max);
      if (chart.type === 'garment' || !allPoints || withKey.length < 2) {
        withKey.forEach((s) => {
          const m = s.measurements[key];
          m.lo = m.min; m.hi = m.max;
        });
        return;
      }
      const sorted = withKey.slice().sort((a, b) => a.measurements[key].min - b.measurements[key].min);
      sorted.forEach((s, i) => {
        const v = s.measurements[key].min;
        const prev = i > 0 ? sorted[i - 1].measurements[key].min : null;
        const next = i < sorted.length - 1 ? sorted[i + 1].measurements[key].min : null;
        const gapDown = Math.max(0.5, prev != null ? (v - prev) / 2 : (next - v) / 2);
        const gapUp = Math.max(0.5, next != null ? (next - v) / 2 : (v - prev) / 2);
        s.measurements[key].lo = v - gapDown;
        s.measurements[key].hi = v + gapUp;
      });
    });
    return chart;
  }

  /**
   * Turn a grid of cell text into a size chart, or null if it isn't one.
   * opts: { contextText, tableUnit, contextUnit }
   */
  function parseGrid(rawGrid, opts) {
    opts = opts || {};
    const grid = (rawGrid || []).map((r) => (r || []).map(clean)).filter((r) => r.some(Boolean));
    if (grid.length < 2) return null;
    const width = Math.max(...grid.map((r) => r.length));
    grid.forEach((r) => { while (r.length < width) r.push(''); });

    const candidates = [readRowsAsSizes(grid, opts), readRowsAsSizes(transpose(grid), opts)].filter(Boolean);
    if (!candidates.length) return null;
    const score = (c) => c.sizes.length * c.keys.length + c.sizes.reduce((n, s) => n + Object.keys(s.measurements).length, 0);
    candidates.sort((a, b) => score(b) - score(a));
    const chart = candidates[0];
    chart.type = chartType((opts.contextText || '') + ' ' + chart.headers, chart.flat);
    return addBands(chart);
  }

  /** "X-Large", "Extra large", "US 2XL" and "xl" all become "XL". */
  function normalizeSize(label) {
    let s = clean(label).toUpperCase();
    s = s.replace(/\(.*?\)/g, ' ');
    s = s.replace(/^(US|UK|EU|IT|FR|JP|AU|INT|INTL|SIZE)\b[\s:]*(?=\S)/, '');
    s = s.replace(/EXTRA[\s-]*/g, 'X');
    s = s.replace(/X[\s-]+(?=X|S|L|LARGE|SMALL)/g, 'X');
    s = s.replace(/SMALL/g, 'S').replace(/MEDIUM/g, 'M').replace(/LARGE/g, 'L');
    s = s.replace(/[\s\-_.]/g, '');
    s = s.replace(/^(\d)X([SL])$/, (m, n, l) => 'X'.repeat(Number(n)) + l);
    return s;
  }

  function findSizeIndex(chart, label) {
    const want = normalizeSize(label);
    if (!want) return -1;
    return chart.sizes.findIndex((s) => s.labels.some((l) => normalizeSize(l) === want));
  }

  /** How one size fits one person, measurement by measurement. */
  function evaluateSize(chart, size, user) {
    const results = [];
    chart.keys.forEach((key) => {
      const m = size.measurements[key];
      const v = user[key];
      if (!m || !(v > 0)) return;
      const info = BY_KEY[key];
      let status = 'good';
      let severity = 0;
      let distance = 0;
      if (chart.type === 'garment') {
        const g = (m.min + m.max) / 2;
        if (info.kind === 'length') {
          const diff = g - v;
          if (diff < -1) { status = 'short'; distance = -diff - 1; }
          else if (diff > 1) { status = 'long'; distance = diff - 1; }
          severity = distance === 0 ? 0 : distance <= 1 ? 1 : 2;
        } else {
          const [lo, hi] = GARMENT_EASE[key] || [0, 3];
          const ease = g - v;
          if (ease < lo) { status = 'tight'; distance = lo - ease; severity = distance <= 1.5 ? 1 : 2; }
          else if (ease > hi) { status = 'loose'; distance = ease - hi; severity = distance <= 2 ? 1 : 2; }
        }
      } else {
        const tol = key === 'neck' ? 0.5 : 1;
        if (info.kind === 'length') {
          if (v > m.hi) { status = 'short'; distance = v - m.hi; }
          else if (v < m.lo) { status = 'long'; distance = m.lo - v; }
        } else if (v > m.hi) { status = 'tight'; distance = v - m.hi; }
        else if (v < m.lo) { status = 'loose'; distance = m.lo - v; }
        severity = distance === 0 ? 0 : distance <= tol ? 1 : 2;
      }
      results.push({ key, label: info.label, status, severity, distance, user: v, min: m.min, max: m.max });
    });
    return results;
  }

  function penalty(results) {
    return results.reduce((sum, r) => {
      const w = BY_KEY[r.key].weight;
      const tightness = r.status === 'tight' || r.status === 'short' ? 1.5 : 1;
      const centre = Math.abs(r.user - (r.min + r.max) / 2) * 0.02;
      return sum + w * (r.distance * tightness + centre);
    }, 0);
  }

  /** The size whose measurements suit this person best, or null. */
  function recommend(chart, user) {
    let best = null;
    chart.sizes.forEach((size, index) => {
      const results = evaluateSize(chart, size, user);
      if (!results.length) return;
      const score = penalty(results) - results.length * 0.001;
      if (!best || score < best.score) best = { index, score, results };
    });
    return best;
  }

  /** Of several charts on a page, the one that best matches what we know. */
  function chooseChart(charts, user) {
    const overlap = (c) => c.keys.filter((k) => user[k] > 0).length;
    return charts.slice().sort((a, b) => overlap(b) - overlap(a) || b.sizes.length - a.sizes.length)[0] || null;
  }

  function statusText(r) {
    if (r.status === 'good') return 'Good fit';
    const words = { tight: 'tight', loose: 'loose', short: 'short', long: 'long' }[r.status];
    return r.severity === 1 ? 'A bit ' + words : 'Too ' + words;
  }

  function toUnit(inches, unit) {
    return unit === 'cm' ? inches * CM_PER_IN : inches;
  }

  function formatValue(inches, unit) {
    if (unit === 'cm') return String(Math.round(inches * CM_PER_IN));
    return String(Math.round(inches * 2) / 2);
  }

  function formatRange(min, max, unit) {
    const a = formatValue(min, unit);
    const b = formatValue(max, unit);
    return (a === b ? a : a + '–' + b) + ' ' + unit;
  }

  const api = {
    CM_PER_IN, MEASUREMENTS, BY_KEY,
    clean, identifyMeasurement, unitOfLabel, unitOfContext, extractNumbers, parseCell,
    parseGrid, normalizeSize, findSizeIndex, evaluateSize, recommend, chooseChart,
    statusText, toUnit, formatValue, formatRange,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FitCheckCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
