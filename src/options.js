// Fit Check: the page where you save your measurements (stored only in chrome.storage.local).
(() => {
  'use strict';
  const FC = window.FitCheckCore;
  const STORAGE_KEY = 'fitCheck';

  const HINTS = {
    chest: 'Around the fullest part of your chest or bust, under the arms.',
    waist: 'Around your natural waist, usually just above the belly button.',
    hips: 'Around the fullest part of your hips and seat.',
    inseam: 'Inside of the leg, from the crotch to the ankle.',
    shoulder: 'Across the back, from one shoulder point to the other.',
    sleeve: 'From the shoulder point down to the wrist, arm relaxed.',
    neck: 'Around the base of the neck, where a shirt collar sits.',
    thigh: 'Around the fullest part of one thigh.',
  };
  // Sensible limits in inches, to catch typos like 380 instead of 38.
  const LIMITS = { chest: [20, 70], waist: [16, 70], hips: [20, 75], inseam: [15, 45], shoulder: [10, 30], sleeve: [15, 45], neck: [10, 25], thigh: [10, 45] };

  const fields = document.getElementById('fields');
  const status = document.getElementById('status');
  let unit = 'in';
  let saved = {};

  FC.MEASUREMENTS.slice().sort((a, b) => order(a.key) - order(b.key)).forEach((m) => {
    const row = document.createElement('div');
    row.className = 'field';
    const label = document.createElement('label');
    label.htmlFor = 'm-' + m.key;
    label.textContent = m.key === 'chest' ? 'Chest / bust' : m.label;
    const input = document.createElement('input');
    input.id = 'm-' + m.key;
    input.type = 'number';
    input.step = '0.1';
    input.min = '0';
    input.inputMode = 'decimal';
    input.dataset.key = m.key;
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = HINTS[m.key];
    row.append(label, input, hint);
    fields.appendChild(row);
  });

  function order(key) {
    return ['chest', 'waist', 'hips', 'inseam', 'shoulder', 'sleeve', 'neck', 'thigh'].indexOf(key);
  }

  function inputs() { return Array.from(fields.querySelectorAll('input')); }

  function show() {
    document.querySelector('input[name="unit"][value="' + unit + '"]').checked = true;
    inputs().forEach((input) => {
      const v = saved[input.dataset.key];
      input.value = v > 0 ? String(Math.round(FC.toUnit(v, unit) * 10) / 10) : '';
      input.placeholder = unit;
    });
  }

  function readForm() {
    const out = {};
    let ok = true;
    inputs().forEach((input) => {
      input.classList.remove('invalid');
      const raw = input.value.trim();
      if (!raw) return;
      const n = Number(raw);
      const inches = unit === 'cm' ? n / FC.CM_PER_IN : n;
      const [lo, hi] = LIMITS[input.dataset.key];
      if (!(n > 0) || inches < lo || inches > hi) { input.classList.add('invalid'); ok = false; return; }
      out[input.dataset.key] = Math.round(inches * 100) / 100;
    });
    return ok ? out : null;
  }

  function setStatus(text, isError) {
    status.textContent = text;
    status.className = isError ? 'error' : '';
  }

  document.querySelectorAll('input[name="unit"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const current = readForm();
      if (current) saved = current;
      unit = radio.value;
      show();
    });
  });

  document.getElementById('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const m = readForm();
    if (!m) { setStatus('Some numbers look off. Check the boxes in red.', true); return; }
    saved = m;
    chrome.storage.local.set({ [STORAGE_KEY]: { unit, measurements: m, updatedAt: Date.now() } }, () => {
      setStatus('Saved.');
      setTimeout(() => setStatus(''), 2500);
    });
  });

  document.getElementById('clear').addEventListener('click', () => {
    saved = {};
    chrome.storage.local.remove(STORAGE_KEY, () => { show(); setStatus('Cleared.'); });
  });

  chrome.storage.local.get(STORAGE_KEY, (data) => {
    const s = data && data[STORAGE_KEY];
    if (s) { unit = s.unit === 'cm' ? 'cm' : 'in'; saved = s.measurements || {}; }
    show();
  });
})();
