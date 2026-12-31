/* ==========================================================================
   Toolkit Pro — Nepal Calculator (Salary Tax, VAT & Land)
   Money is kept in whole paisa and area in whole 1/64 sq ft, so nothing drifts.
   Rates live in js/data/nepal-tax.js.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { showToast } = FCPro.utils;
  const TAX = FCPro.nepalTax;

  const paisa = rupees => Math.round((Number(rupees) || 0) * 100);
  const percentOf = (amount, percent) => Math.round(amount * percent / 100);

  /* ---- Salary tax ----------------------------------------------------------- */

  /** Tax on a yearly taxable income (paisa), slab by slab. */
  function slabTax(taxable, { firstSlabFree = false } = {}) {
    let left = Math.max(0, taxable);
    const rows = TAX.slabs.map((slab, i) => {
      const amount = Math.min(left, slab.width * 100);
      left -= amount;
      const rate = i === 0 && firstSlabFree ? 0 : slab.rate;
      return { rate, amount, tax: percentOf(amount, rate) };
    });
    return { rows, tax: rows.reduce((s, r) => s + r.tax, 0) };
  }

  /** All money inputs in paisa. Monthly: basic, allowances, cit. Yearly: the rest. */
  function salaryTax(i) {
    const fund = TAX.funds[i.fund] || TAX.funds.none;
    const basic = i.basic * 12;
    const cash = basic + i.allowances * 12 + i.bonus;
    const employer = percentOf(basic, fund.employer);
    const employee = percentOf(basic, fund.employee) + i.cit * 12;
    const income = cash + employer;
    const retirement = Math.min(employer + employee, Math.floor(income / 3), TAX.retirementCap * 100);
    const insurance = ['life', 'health', 'house'].reduce((s, k) => s + Math.min(i[k] || 0, TAX.insuranceCaps[k] * 100), 0);
    const relief = (i.remote || 0) + (i.disability || 0);
    const taxable = Math.max(0, income - retirement - insurance - relief);
    const slabs = slabTax(taxable, fund);
    const rebate = i.female ? percentOf(slabs.tax, TAX.femaleRebate) : 0;
    const tax = slabs.tax - rebate;
    const takeHome = cash - employee - tax;
    return { cash, employer, employee, income, retirement, insurance, relief, taxable, rows: slabs.rows, rebate, tax, takeHome, monthly: Math.round(takeHome / 12) };
  }

  /** Monthly gross salary (paisa) that leaves `target` a month, found by bisection. */
  function grossFor(target, inputs, basicShare) {
    const at = gross => {
      const basic = percentOf(gross, basicShare);
      return { ...inputs, basic, allowances: gross - basic };
    };
    let lo = 0, hi = Math.max(100000, target * 2);
    while (salaryTax(at(hi)).monthly < target && hi < 1e13) hi *= 2;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (salaryTax(at(mid)).monthly >= target) hi = mid; else lo = mid + 1;
    }
    return at(lo);
  }

  /* ---- VAT -------------------------------------------------------------------- */
  function vat(amount, rate, mode) {
    if (mode === 'add') { const tax = percentOf(amount, rate); return { net: amount, tax, total: amount + tax }; }
    const net = Math.round(amount * 100 / (100 + rate));
    return { net, tax: amount - net, total: amount };
  }

  /* ---- Land ------------------------------------------------------------------- */
  const SQFT = 64;                       // area units in one square foot
  const SQM_PER_SQFT = 0.09290304;       // exact by definition
  const LAND = {
    hill: { label: 'Ropani', units: [['Ropani', 5476 * 64], ['Aana', 342.25 * 64], ['Paisa', 85.5625 * 64], ['Daam', 21.390625 * 64]] },
    terai: { label: 'Bigha', units: [['Bigha', 72900 * 64], ['Kattha', 3645 * 64], ['Dhur', 182.25 * 64]] },
    sqft: { label: 'Sq ft', units: [['Sq ft', SQFT]] },
    sqm: { label: 'Sq m', units: [['Sq m', SQFT / SQM_PER_SQFT]] },
    hectare: { label: 'Hectare', units: [['Hectare', SQFT / SQM_PER_SQFT * 10000]] }
  };

  const toArea = (system, values) => Math.round(LAND[system].units.reduce((s, [, size], i) => s + (Number(values[i]) || 0) * size, 0));

  /** Splits an area into a system's units. Only the smallest is rounded, then carried upward. */
  function fromArea(system, area, decimals = 2) {
    const units = LAND[system].units;
    const last = units.length - 1, scale = 10 ** decimals;
    let left = area;
    const values = units.map(([, size], i) => {
      if (i === last) return Math.round(left / size * scale) / scale;
      const n = Math.floor(left / size);
      left -= n * size;
      return n;
    });
    for (let i = last; i > 0; i--) {
      const limit = units[i - 1][1] / units[i][1];
      if (values[i] >= limit) { values[i] -= limit; values[i - 1]++; }
    }
    return values;
  }

  FCPro.nepalCalc = { slabTax, salaryTax, grossFor, vat, toArea, fromArea, LAND };

  /* ---- Screen ------------------------------------------------------------------ */
  const money = p => `Rs. ${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const whole = p => `Rs. ${Math.round(p / 100).toLocaleString('en-IN')}`;
  const number = (n, digits = 2) => n.toLocaleString('en-IN', { maximumFractionDigits: digits });

  function mountNepalCalculator(root) {
    let tab = 'tax', target = 'net', fund = 'none', vatMode = 'add', system = 'hill';
    let area = toArea('hill', [1]);
    let last = null; // what the PDF prints

    const amountField = (id, label, value = '') => `
      <div class="field"><label class="field-label" for="${id}">${label}</label>
        <input type="number" id="${id}" class="input" inputmode="decimal" min="0" step="any" value="${value}"></div>`;
    const seg = (name, items, active) => `<div class="seg-group">${items.map(([id, label]) => `<button type="button" class="seg-btn ${id === active ? 'active' : ''}" data-${name}="${id}">${label}</button>`).join('')}</div>`;

    root.innerHTML = `
      <div class="fin-top-bar">
        <div class="fin-nav-pills tabs-3" role="tablist">
          <button type="button" class="fin-nav-item active" data-ctab="tax">Salary Tax</button>
          <button type="button" class="fin-nav-item" data-ctab="vat">VAT</button>
          <button type="button" class="fin-nav-item" data-ctab="land">Land</button>
        </div>
        <span class="fmt-chip" id="nc-year">${TAX.year}</span>
      </div>
      <div class="fin-grid">
        <div class="ws-main-card">
          <div data-section="tax">
            <div class="fin-target-bar">
              <span class="fin-target-label">Calculate:</span>
              <div class="fin-radio-group">
                <label class="fin-radio"><input type="radio" name="ncTarget" value="net" checked> Take-home</label>
                <label class="fin-radio"><input type="radio" name="ncTarget" value="gross"> Gross salary</label>
              </div>
            </div>
            <div data-target="net" class="row-2">
              ${amountField('nc-basic', 'Monthly basic', 60000)}
              ${amountField('nc-allow', 'Monthly allowances', 20000)}
            </div>
            <div data-target="gross" class="row-2 hidden">
              ${amountField('nc-want', 'Monthly take-home', 100000)}
              ${amountField('nc-share', 'Basic share %', 60)}
            </div>
            <div class="row-2">
              ${amountField('nc-bonus', 'Yearly bonus')}
              ${amountField('nc-cit', 'Monthly CIT')}
            </div>
            <div class="field"><span class="field-label">Retirement fund</span>
              ${seg('fund', Object.entries(TAX.funds).map(([id, f]) => [id, f.label]), fund)}</div>
            <div class="row-3">
              ${amountField('nc-life', 'Life insurance')}
              ${amountField('nc-health', 'Health insurance')}
              ${amountField('nc-house', 'House insurance')}
            </div>
            <details class="tool-settings">
              <summary>⚙ Settings</summary>
              <div class="tool-settings-body">
                <div class="row-2">
                  <div class="field"><label class="field-label" for="nc-remote">Remote area</label>
                    <select id="nc-remote" class="select">${Object.entries(TAX.remoteAreas).map(([id, v]) => `<option value="${v}">${id === 'none' ? 'None' : `${id} · ${v.toLocaleString('en-IN')}`}</option>`).join('')}</select></div>
                  ${amountField('nc-disability', 'Disability relief')}
                </div>
                <label class="checkbox-row"><input type="checkbox" id="nc-female"><span>Female, salary only</span></label>
              </div>
            </details>
            <button type="button" class="btn btn-primary btn-lg btn-block" id="nc-pdf">Download PDF</button>
          </div>

          <div data-section="vat" class="hidden">
            <div class="field">${seg('vat', [['add', 'Add VAT'], ['remove', 'Remove VAT']], vatMode)}</div>
            ${amountField('nc-amount', 'Amount', 1000)}
            <div class="field">
              <label class="field-label" for="nc-rate">Rate %</label>
              <input type="number" id="nc-rate" class="input" inputmode="decimal" min="0" max="100" step="any" value="${TAX.vat}">
              <div class="quick-chips nc-gap"><button type="button" class="qchip" data-rate="${TAX.vat}">${TAX.vat}%</button><button type="button" class="qchip" data-rate="5">5%</button></div>
            </div>
          </div>

          <div data-section="land" class="hidden">
            <div class="field">${seg('land', Object.entries(LAND).map(([id, s]) => [id, s.label]), system)}</div>
            <div id="nc-land-in" class="nc-land-in"></div>
            <div class="row-2">
              ${amountField('nc-price', 'Price')}
              <div class="field"><label class="field-label" for="nc-per">Per</label>
                <select id="nc-per" class="select">${Object.values(LAND).flatMap(s => s.units).map(([name, size]) => `<option value="${size}">${name}</option>`).join('')}</select></div>
            </div>
          </div>
        </div>

        <div class="ws-panel-card">
          <div class="fin-summary">
            <div class="fin-summary-label" id="nc-label"></div>
            <div class="fin-total-val" id="nc-total" aria-live="polite"></div>
            <div class="fin-interest-val" id="nc-sub"></div>
          </div>
          <div id="nc-slabs" class="nc-slabs"></div>
          <dl class="nc-rows" id="nc-rows"></dl>
        </div>
      </div>
    `;

    const q = sel => root.querySelector(sel);
    const val = id => Math.max(0, Number(q(`#${id}`).value) || 0);
    const rowsHtml = rows => rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

    function show(label, total, sub, rows, slabs = []) {
      q('#nc-label').textContent = label;
      q('#nc-total').textContent = total;
      q('#nc-sub').textContent = sub;
      q('#nc-rows').innerHTML = rowsHtml(rows);
      const sum = slabs.reduce((s, r) => s + r.amount, 0);
      q('#nc-slabs').innerHTML = sum ? `
        <div class="size-bar-track nc-bar">${slabs.map((r, i) => `<span class="nc-slab s${i}" style="width:${r.amount / sum * 100}%"></span>`).join('')}</div>
        ${slabs.map((r, i) => (r.amount ? `<div class="nc-slab-row"><span><i class="nc-dot s${i}"></i>${r.rate}%</span><span>${whole(r.amount)}</span><strong>${whole(r.tax)}</strong></div>` : '')).join('')}` : '';
    }

    function calcTax() {
      const share = Math.min(100, val('nc-share'));
      let inputs = {
        fund, basic: paisa(val('nc-basic')), allowances: paisa(val('nc-allow')), bonus: paisa(val('nc-bonus')), cit: paisa(val('nc-cit')),
        life: paisa(val('nc-life')), health: paisa(val('nc-health')), house: paisa(val('nc-house')),
        remote: paisa(q('#nc-remote').value), disability: paisa(val('nc-disability')), female: q('#nc-female').checked
      };
      if (target === 'gross') inputs = grossFor(paisa(val('nc-want')), inputs, share);
      const r = salaryTax(inputs);
      const rows = [
        ...(target === 'gross' ? [['Monthly basic', money(inputs.basic)], ['Monthly allowances', money(inputs.allowances)], ['Monthly take-home', money(r.monthly)]] : []),
        ['Yearly income', money(r.income)],
        ['Retirement deduction', money(r.retirement)],
        ['Insurance', money(r.insurance)],
        ...(r.relief ? [['Relief', money(r.relief)]] : []),
        ['Taxable income', money(r.taxable)],
        ...(r.rebate ? [['Female rebate', money(r.rebate)]] : []),
        ['Your contributions', money(r.employee)],
        ['Yearly take-home', money(r.takeHome)]
      ];
      last = { inputs, r, rows };
      if (target === 'gross') show('Monthly gross', money(inputs.basic + inputs.allowances), `Yearly tax: ${money(r.tax)}`, rows, r.rows);
      else show(inputs.bonus ? 'Average monthly take-home' : 'Monthly take-home', money(r.monthly), `Yearly tax: ${money(r.tax)}`, rows, r.rows);
    }

    function calcVat() {
      const rate = Math.min(100, val('nc-rate'));
      const r = vat(paisa(val('nc-amount')), rate, vatMode);
      show(vatMode === 'add' ? 'Total' : 'Before VAT', money(vatMode === 'add' ? r.total : r.net), `VAT: ${money(r.tax)}`,
        [['Before VAT', money(r.net)], [`VAT ${number(rate)}%`, money(r.tax)], ['Total', money(r.total)]]);
    }

    function renderLandInputs() {
      const units = LAND[system].units;
      const values = fromArea(system, area, system === 'hectare' ? 6 : 2);
      q('#nc-land-in').innerHTML = units.map(([name], i) => amountField(`nc-u${i}`, name, values[i] || '')).join('');
      units.forEach((_, i) => q(`#nc-u${i}`).addEventListener('input', () => {
        area = toArea(system, units.map((__, k) => val(`nc-u${k}`)));
        calcLand();
      }));
    }

    function calcLand() {
      const text = (id, digits) => {
        const values = fromArea(id, area, digits);
        if (LAND[id].units.length === 1) return number(values[0], digits);
        const parts = LAND[id].units.map(([name], i) => (values[i] ? `${number(values[i])} ${name}` : '')).filter(Boolean);
        return parts.join(' ') || `0 ${LAND[id].units[0][0]}`;
      };
      const price = val('nc-price');
      const main = LAND[system].units.length > 1 ? text(system) : `${text(system, system === 'hectare' ? 6 : 2)} ${LAND[system].label}`;
      const code = (id) => fromArea(id, area).map(v => number(v)).join('-');
      show(LAND[system].label, main, price ? `Price: ${money(Math.round(price * 100 * area / Number(q('#nc-per').value)))}` : '', [
        ['Ropani-Aana-Paisa-Daam', code('hill')],
        ['Bigha-Kattha-Dhur', code('terai')],
        ['Sq ft', text('sqft', 2)], ['Sq m', text('sqm', 2)], ['Hectare', text('hectare', 6)]
      ]);
    }

    const calculate = () => ({ tax: calcTax, vat: calcVat, land: calcLand })[tab]();

    const pick = (name, apply) => root.querySelectorAll(`[data-${name}]`).forEach(b => b.addEventListener('click', () => {
      root.querySelectorAll(`[data-${name}]`).forEach(x => x.classList.toggle('active', x === b));
      apply(b.dataset[name]);
      calculate();
    }));
    pick('fund', id => { fund = id; });
    pick('vat', id => { vatMode = id; });
    pick('land', id => { system = id; renderLandInputs(); });
    root.querySelectorAll('[data-ctab]').forEach((b, i) => b.addEventListener('click', () => {
      tab = b.dataset.ctab;
      root.querySelectorAll('[data-ctab]').forEach(x => x.classList.toggle('active', x === b));
      q('.fin-nav-pills').style.setProperty('--tab', i);
      root.querySelectorAll('[data-section]').forEach(s => s.classList.toggle('hidden', s.dataset.section !== tab));
      q('#nc-year').classList.toggle('hidden', tab === 'land');
      calculate();
    }));
    root.querySelectorAll('[name="ncTarget"]').forEach(r => r.addEventListener('change', () => {
      target = r.value;
      root.querySelectorAll('[data-target]').forEach(s => s.classList.toggle('hidden', s.dataset.target !== target));
      calculate();
    }));
    root.querySelectorAll('[data-rate]').forEach(b => b.addEventListener('click', () => { q('#nc-rate').value = b.dataset.rate; calculate(); }));
    root.querySelectorAll('.ws-main-card [id^="nc-"]').forEach(el => { if (/^(INPUT|SELECT)$/.test(el.tagName)) el.addEventListener('input', calculate); });

    q('#nc-pdf').addEventListener('click', () => {
      if (!global.jspdf?.jsPDF) return showToast('PDF library still loading.', 'warning');
      const { inputs, r, rows } = last;
      const doc = new global.jspdf.jsPDF();
      doc.setTextColor(30, 41, 59); doc.setFontSize(22); doc.setFont('helvetica', 'bold');
      doc.text(`Salary Tax ${TAX.year}`, 14, 22);
      doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.5); doc.line(14, 28, 196, 28);
      const table = (startY, head, body) => doc.autoTable({
        startY, head: [head], body, theme: 'grid',
        styles: { font: 'helvetica', fontSize: 10, cellPadding: 3.5, lineColor: [226, 232, 240], lineWidth: 0.1, textColor: [30, 41, 59] },
        headStyles: { fillColor: [13, 148, 136], textColor: 255, fontStyle: 'bold' },
        columnStyles: Object.fromEntries(head.slice(1).map((_, i) => [i + 1, { halign: 'right' }]))
      });
      table(34, ['Item', 'Amount'], [
        ...(target === 'gross' ? [] : [['Monthly basic', money(inputs.basic)], ['Monthly allowances', money(inputs.allowances)], ['Monthly take-home', money(r.monthly)]]),
        ...rows, ['Yearly tax', money(r.tax)]
      ]);
      table(doc.lastAutoTable.finalY + 8, ['Rate', 'Income', 'Tax'], r.rows.filter(s => s.amount).map(s => [`${s.rate}%`, money(s.amount), money(s.tax)]));
      doc.setFontSize(9); doc.setTextColor(148, 163, 184);
      doc.text('Generated by bit.ly/toolkitnp', 14, doc.internal.pageSize.height - 10);
      doc.save('Salary-Tax.pdf');
    });

    renderLandInputs();
    calculate();
  }

  FCPro.extraTools = { ...(FCPro.extraTools || {}), 'nepal-calculator': mountNepalCalculator };
})(window);
