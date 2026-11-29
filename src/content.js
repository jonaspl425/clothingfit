/*
 * Fit Check: runs on the current page only when you click the toolbar button.
 * It finds size charts and the selected size, compares them with the
 * measurements saved on this computer, and shows the result in a small panel.
 * Nothing is sent anywhere.
 */
(() => {
  'use strict';

  const FC = window.FitCheckCore;
  const HOST_ID = 'fit-check-extension-panel';
  const STORAGE_KEY = 'fitCheck';
  const BLOCK_TAGS = /^(DIV|P|LI|BR|TR|TD|TH|UL|OL)$/;

  // ---------- reading the page ----------

  /** Text of a cell, keeping a space where a <br> or a nested block splits it. */
  function cellText(el) {
    let out = '';
    const walk = (node) => {
      node.childNodes.forEach((child) => {
        if (child.nodeType === 3) out += child.nodeValue;
        else if (child.nodeType === 1) {
          const tag = child.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE') return;
          if (BLOCK_TAGS.test(tag)) out += ' ';
          walk(child);
          if (BLOCK_TAGS.test(tag)) out += ' ';
        }
      });
    };
    walk(el);
    return FC.clean(out);
  }

  /** An HTML table as rows of cell text, with merged cells repeated. */
  function tableToGrid(table) {
    const grid = [];
    Array.from(table.rows || []).forEach((tr, r) => {
      grid[r] = grid[r] || [];
      let c = 0;
      Array.from(tr.cells).forEach((cell) => {
        while (grid[r][c] !== undefined) c++;
        const text = cellText(cell);
        const colSpan = Math.min(parseInt(cell.colSpan, 10) || 1, 20);
        const rowSpan = Math.min(parseInt(cell.rowSpan, 10) || 1, 50);
        for (let i = 0; i < rowSpan; i++) {
          grid[r + i] = grid[r + i] || [];
          for (let j = 0; j < colSpan; j++) grid[r + i][c + j] = text;
        }
        c += colSpan;
      });
    });
    return grid.map((row) => Array.from(row || [], (v) => (v === undefined ? '' : v)));
  }

  /** A table built from <div role="table"> style markup. */
  function ariaTableToGrid(el) {
    const rows = Array.from(el.querySelectorAll('[role="row"]'))
      .filter((row) => row.closest('[role="table"],[role="grid"]') === el);
    return rows.map((row) => Array.from(
      row.querySelectorAll('[role="cell"],[role="gridcell"],[role="columnheader"],[role="rowheader"]'),
    ).map(cellText));
  }

  function contextFor(el) {
    const parts = [];
    const caption = el.querySelector && el.querySelector('caption');
    if (caption) parts.push(cellText(caption));
    if (el.getAttribute('aria-label')) parts.push(el.getAttribute('aria-label'));
    let prev = el.previousElementSibling;
    for (let i = 0; prev && i < 3; i++, prev = prev.previousElementSibling) {
      parts.push(FC.clean(prev.textContent).slice(0, 300));
    }
    const near = parts.join(' ');
    let wide = '';
    let node = el.parentElement;
    for (let i = 0; node && i < 4; i++, node = node.parentElement) {
      wide = FC.clean(node.textContent).slice(0, 3000);
    }
    return { near, wide };
  }

  function findCharts() {
    const charts = [];
    const tables = Array.from(document.querySelectorAll('table, [role="table"], [role="grid"]'))
      .filter((t) => !t.closest('#' + HOST_ID));
    tables.forEach((t) => {
      const grid = t.tagName === 'TABLE' ? tableToGrid(t) : ariaTableToGrid(t);
      const ctx = contextFor(t);
      const near = FC.unitOfContext(ctx.near);
      const wide = FC.unitOfContext(ctx.wide);
      const chart = FC.parseGrid(grid, {
        contextText: ctx.near + ' ' + ctx.wide,
        tableUnit: near === 'in' || near === 'cm' ? near : null,
        contextUnit: wide === 'in' || wide === 'cm' ? wide : null,
      });
      if (chart) charts.push(chart);
    });
    return charts;
  }

  const SIZE_HINT = /size/i;
  const PLACEHOLDER = /select|choose|pick|please|^size$|^--/i;

  function looksLikeSize(text) {
    const t = FC.clean(text);
    return t.length > 0 && t.length <= 16 && !PLACEHOLDER.test(t);
  }

  function hintedAsSize(el) {
    let node = el;
    for (let i = 0; node && i < 5; i++, node = node.parentElement) {
      const attrs = [node.id, node.getAttribute && node.getAttribute('class'), node.getAttribute && node.getAttribute('name'),
        node.getAttribute && node.getAttribute('aria-label'), node.getAttribute && node.getAttribute('data-option-name'),
        node.getAttribute && node.getAttribute('data-name')].join(' ');
      if (SIZE_HINT.test(attrs)) return true;
      if (node.tagName === 'FIELDSET') {
        const legend = node.querySelector('legend');
        if (legend && SIZE_HINT.test(legend.textContent)) return true;
      }
    }
    return false;
  }

  function labelFor(input) {
    if (input.id) {
      const l = document.querySelector('label[for="' + CSS.escape(input.id) + '"]');
      if (l) return FC.clean(l.textContent);
    }
    const parent = input.closest('label');
    if (parent) return FC.clean(parent.textContent);
    return FC.clean(input.getAttribute('aria-label') || input.value);
  }

  /** The size currently chosen on the page, if we can tell. */
  function findSelectedSize() {
    for (const sel of document.querySelectorAll('select')) {
      if (!hintedAsSize(sel)) continue;
      const opt = sel.options[sel.selectedIndex];
      if (opt && looksLikeSize(opt.textContent) && opt.value !== '') return FC.clean(opt.textContent);
    }
    for (const input of document.querySelectorAll('input[type="radio"]:checked')) {
      if (!hintedAsSize(input)) continue;
      const text = labelFor(input);
      if (looksLikeSize(text)) return text;
    }
    const pressed = document.querySelectorAll(
      '[aria-checked="true"], [aria-pressed="true"], [aria-selected="true"], [aria-current="true"]',
    );
    for (const el of pressed) {
      const text = FC.clean(el.getAttribute('aria-label') || el.textContent);
      if (hintedAsSize(el) && looksLikeSize(text)) return text;
    }
    for (const el of document.querySelectorAll('.selected, .active, .is-selected, .is-active, .checked')) {
      const text = FC.clean(el.textContent);
      if (hintedAsSize(el) && looksLikeSize(text)) return text;
    }
    return null;
  }

  // ---------- the panel ----------

  const STYLE = `
    :host { all: initial; }
    .panel { position: fixed; top: 16px; right: 16px; z-index: 2147483647; width: 320px; max-height: 80vh; overflow: auto;
      background: #fff; color: #1d1d1f; border-radius: 14px; box-shadow: 0 10px 40px rgba(0,0,0,.25);
      font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 16px; box-sizing: border-box; }
    .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    .title { font-weight: 700; font-size: 15px; color: #1f7a6d; }
    .close { border: 0; background: none; font-size: 20px; cursor: pointer; color: #666; line-height: 1; }
    .big { font-size: 22px; font-weight: 700; margin: 2px 0 4px; }
    .muted { color: #666; font-size: 12px; }
    .row { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; padding: 8px 0; border-top: 1px solid #eee; }
    .row .name { font-weight: 600; }
    .row .detail { grid-column: 1 / -1; color: #666; font-size: 12px; }
    .good { color: #1a7f37; font-weight: 600; } .warn { color: #b26b00; font-weight: 600; } .bad { color: #c62828; font-weight: 600; }
    select, button.action { font: inherit; padding: 4px 8px; border-radius: 8px; border: 1px solid #ccc; background: #fafafa; cursor: pointer; }
    button.action { background: #1f7a6d; color: #fff; border-color: #1f7a6d; margin-top: 8px; }
    .pick { display: flex; align-items: center; gap: 8px; margin: 10px 0 4px; }
    p { margin: 6px 0; }
  `;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function openPanel() {
    const old = document.getElementById(HOST_ID);
    if (old) old.remove();
    const host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    const panel = el('div', 'panel');
    const head = el('div', 'head');
    head.appendChild(el('div', 'title', 'Fit Check'));
    const close = el('button', 'close', '×');
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => host.remove());
    head.appendChild(close);
    const body = el('div', 'body');
    panel.append(head, body);
    shadow.append(style, panel);
    document.documentElement.appendChild(host);
    return body;
  }

  function settingsButton(text) {
    const b = el('button', 'action', text || 'Open my measurements');
    b.addEventListener('click', () => {
      try { chrome.runtime.sendMessage({ type: 'fitCheck:openOptions' }); } catch (e) { /* ignore */ }
    });
    return b;
  }

  function toneFor(r) {
    if (r.status === 'good') return 'good';
    return r.severity === 1 ? 'warn' : 'bad';
  }

  function renderFit(body, state) {
    const { charts, user, unit, selected } = state;
    let chartIndex = state.chartIndex;
    const chart = charts[chartIndex];
    body.textContent = '';
    const rec = FC.recommend(chart, user);
    if (!rec) {
      const names = chart.keys.map((k) => FC.BY_KEY[k].label).join(', ');
      body.appendChild(el('p', null, 'This size chart lists ' + names + ', and none of those are in your saved measurements yet.'));
      body.appendChild(settingsButton('Add measurements'));
      return;
    }
    const bestLabel = chart.sizes[rec.index].labels[0];
    body.appendChild(el('div', 'muted', 'Best size for you'));
    body.appendChild(el('div', 'big', bestLabel));

    const selectedIndex = selected ? FC.findSizeIndex(chart, selected) : -1;
    if (selected && selectedIndex >= 0) {
      body.appendChild(el('p', null, 'Selected on the page: ' + selected));
    } else if (selected) {
      body.appendChild(el('p', null, 'Selected on the page: ' + selected + " (that size isn't in this chart)"));
    } else {
      body.appendChild(el('p', 'muted', "I couldn't tell which size is selected on the page."));
    }

    const pick = el('div', 'pick');
    pick.appendChild(el('span', null, 'How size'));
    const select = el('select');
    chart.sizes.forEach((s, i) => {
      const o = el('option', null, s.labels.join(' / '));
      o.value = String(i);
      select.appendChild(o);
    });
    pick.appendChild(select);
    pick.appendChild(el('span', null, 'fits you'));
    body.appendChild(pick);

    const rows = el('div');
    body.appendChild(rows);
    const show = (i) => {
      rows.textContent = '';
      FC.evaluateSize(chart, chart.sizes[i], user).forEach((r) => {
        const row = el('div', 'row');
        row.appendChild(el('span', 'name', r.label));
        row.appendChild(el('span', toneFor(r), FC.statusText(r)));
        const what = chart.type === 'garment' ? 'garment' : 'size';
        row.appendChild(el('span', 'detail',
          'You: ' + FC.formatValue(r.user, unit) + ' ' + unit + ' · ' + what + ': ' + FC.formatRange(r.min, r.max, unit)));
        rows.appendChild(row);
      });
    };
    select.value = String(selectedIndex >= 0 ? selectedIndex : rec.index);
    select.addEventListener('change', () => show(Number(select.value)));
    show(Number(select.value));

    const missing = chart.keys.filter((k) => !(user[k] > 0)).map((k) => FC.BY_KEY[k].label);
    const notes = [];
    notes.push(chart.type === 'garment'
      ? 'This chart lists the clothing’s own measurements, so I allowed for normal room to move.'
      : 'This chart lists body measurements.');
    if (missing.length) notes.push('Add ' + missing.join(', ') + ' to your measurements for a fuller check.');
    notes.push('This is an estimate. Fabric stretch and cut matter too, so check reviews for “runs small” or “runs large”.');
    notes.forEach((n) => body.appendChild(el('p', 'muted', n)));

    if (charts.length > 1) {
      const sw = el('div', 'pick');
      sw.appendChild(el('span', 'muted', 'Size charts found:'));
      const cs = el('select');
      charts.forEach((c, i) => {
        const o = el('option', null, 'Chart ' + (i + 1) + ' (' + c.keys.map((k) => FC.BY_KEY[k].label).join(', ') + ')');
        o.value = String(i);
        cs.appendChild(o);
      });
      cs.value = String(chartIndex);
      cs.addEventListener('change', () => renderFit(body, Object.assign({}, state, { chartIndex: Number(cs.value) })));
      sw.appendChild(cs);
      body.appendChild(sw);
    }
  }

  function render(body, saved) {
    const user = (saved && saved.measurements) || {};
    const unit = (saved && saved.unit) === 'cm' ? 'cm' : 'in';
    if (!Object.values(user).some((v) => v > 0)) {
      body.appendChild(el('p', null, 'Add your measurements first, then click the Fit Check button again on a clothing page.'));
      body.appendChild(settingsButton());
      return;
    }
    const charts = findCharts();
    if (!charts.length) {
      body.appendChild(el('p', null, "I couldn't find a size chart on this page."));
      body.appendChild(el('p', 'muted', 'Many shops hide it behind a “Size guide” or “Size chart” link. Open that, then click the Fit Check button again.'));
      return;
    }
    const best = FC.chooseChart(charts, user);
    const ordered = [best].concat(charts.filter((c) => c !== best));
    renderFit(body, { charts: ordered, chartIndex: 0, user, unit, selected: findSelectedSize() });
  }

  function run() {
    const body = openPanel();
    try {
      chrome.storage.local.get(STORAGE_KEY, (data) => {
        try { render(body, data && data[STORAGE_KEY]); } catch (e) {
          body.textContent = 'Something went wrong while reading this page.';
          console.error('[Fit Check]', e);
        }
      });
    } catch (e) {
      body.textContent = 'Fit Check could not read your saved measurements.';
      console.error('[Fit Check]', e);
    }
  }

  window.__fitCheck = { run, findCharts, findSelectedSize, tableToGrid };
  run();
})();
