/* ==========================================================================
   FileCraft Pro — Utility Tools
   1. Date Converter (AD ↔ BS Bikram Sambat + Day of Week + Days Passed)
   2. Financial Calculator (EMI, SIP & RD — ditto features of financial_calc.html
      styled cleanly to match FileCraft Pro's theme & dark mode)
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});
  const { escapeHtml, showToast } = FCPro.utils;

  /* ========================================================================
     1. NEPALI DATE CONVERTER (AD ↔ BS, 1980–2090 BS / 1923–2034 AD)
     Epoch: 1980-01-01 BS === 1923-04-13 AD (UTC midnight — zero TZ drift)
     ======================================================================== */

  const BS_MONTH_DAYS = {
    1980:[31,32,31,32,31,30,30,30,29,29,30,31], 1981:[31,31,31,32,31,31,29,30,30,29,30,30],
    1982:[31,31,32,31,31,31,30,29,30,29,30,30], 1983:[31,31,32,32,31,30,30,29,30,29,30,30],
    1984:[31,32,31,32,31,30,30,30,29,29,30,31], 1985:[31,31,31,32,31,31,29,30,30,29,30,30],
    1986:[31,31,32,31,31,31,30,29,30,29,30,30], 1987:[31,32,31,32,31,30,30,29,30,29,30,30],
    1988:[31,32,31,32,31,30,30,30,29,29,30,31], 1989:[31,31,31,32,31,31,29,30,30,29,30,30],
    1990:[31,31,32,31,31,31,30,29,30,29,30,30], 1991:[31,32,31,32,31,30,30,30,29,29,30,30],
    1992:[31,32,31,32,31,30,30,30,29,30,29,31], 1993:[31,31,32,31,31,31,30,29,30,29,30,30],
    1994:[31,31,32,31,31,31,30,29,30,29,30,30], 1995:[31,32,31,32,31,30,30,30,29,29,30,30],
    1996:[31,32,31,32,31,30,30,30,29,30,29,31], 1997:[31,31,32,31,31,31,30,29,30,29,30,30],
    1998:[31,31,32,31,31,31,30,29,30,29,30,30], 1999:[31,32,31,32,31,30,30,30,29,29,30,31],
    2000:[30,32,31,32,31,30,30,30,29,30,29,31], 2001:[31,31,32,31,31,31,30,29,30,29,30,30],
    2002:[31,31,32,32,31,30,30,29,30,29,30,30], 2003:[31,32,31,32,31,30,30,30,29,29,30,31],
    2004:[30,32,31,32,31,30,30,30,29,30,29,31], 2005:[31,31,32,31,31,31,30,29,30,29,30,30],
    2006:[31,31,32,32,31,30,30,29,30,29,30,30], 2007:[31,32,31,32,31,30,30,30,29,29,30,31],
    2008:[31,31,31,32,31,31,29,30,30,29,29,31], 2009:[31,31,32,31,31,31,30,29,30,29,30,30],
    2010:[31,31,32,32,31,30,30,29,30,29,30,30], 2011:[31,32,31,32,31,30,30,30,29,29,30,31],
    2012:[31,31,31,32,31,31,29,30,30,29,30,30], 2013:[31,31,32,31,31,31,30,29,30,29,30,30],
    2014:[31,31,32,32,31,30,30,29,30,29,30,30], 2015:[31,32,31,32,31,30,30,30,29,29,30,31],
    2016:[31,31,31,32,31,31,29,30,30,29,30,30], 2017:[31,31,32,31,31,31,30,29,30,29,30,30],
    2018:[31,32,31,32,31,30,30,29,30,29,30,30], 2019:[31,32,31,32,31,30,30,30,29,30,29,31],
    2020:[31,31,31,32,31,31,30,29,30,29,30,30], 2021:[31,31,32,31,31,31,30,29,30,29,30,30],
    2022:[31,32,31,32,31,30,30,30,29,29,30,30], 2023:[31,32,31,32,31,30,30,30,29,30,29,31],
    2024:[31,31,31,32,31,31,30,29,30,29,30,30], 2025:[31,31,32,31,31,31,30,29,30,29,30,30],
    2026:[31,32,31,32,31,30,30,30,29,29,30,31], 2027:[30,32,31,32,31,30,30,30,29,30,29,31],
    2028:[31,31,32,31,31,31,30,29,30,29,30,30], 2029:[31,31,32,31,32,30,30,29,30,29,30,30],
    2030:[31,32,31,32,31,30,30,30,29,29,30,31], 2031:[30,32,31,32,31,30,30,30,29,30,29,31],
    2032:[31,31,32,31,31,31,30,29,30,29,30,30], 2033:[31,31,32,32,31,30,30,29,30,29,30,30],
    2034:[31,32,31,32,31,30,30,30,29,29,30,31], 2035:[30,32,31,32,31,31,29,30,30,29,29,31],
    2036:[31,31,32,31,31,31,30,29,30,29,30,30], 2037:[31,31,32,32,31,30,30,29,30,29,30,30],
    2038:[31,32,31,32,31,30,30,30,29,29,30,31], 2039:[31,31,31,32,31,31,29,30,30,29,30,30],
    2040:[31,31,32,31,31,31,30,29,30,29,30,30], 2041:[31,31,32,32,31,30,30,29,30,29,30,30],
    2042:[31,32,31,32,31,30,30,30,29,29,30,31], 2043:[31,31,31,32,31,31,29,30,30,29,30,30],
    2044:[31,31,32,31,31,31,30,29,30,29,30,30], 2045:[31,32,31,32,31,30,30,29,30,29,30,30],
    2046:[31,32,31,32,31,30,30,30,29,29,30,31], 2047:[31,31,31,32,31,31,30,29,30,29,30,30],
    2048:[31,31,32,31,31,31,30,29,30,29,30,30], 2049:[31,32,31,32,31,30,30,30,29,29,30,30],
    2050:[31,32,31,32,31,30,30,30,29,30,29,31], 2051:[31,31,31,32,31,31,30,29,30,29,30,30],
    2052:[31,31,32,31,31,31,30,29,30,29,30,30], 2053:[31,32,31,32,31,30,30,30,29,29,30,30],
    2054:[31,32,31,32,31,30,30,30,29,30,29,31], 2055:[31,31,32,31,31,31,30,29,30,29,30,30],
    2056:[31,31,32,31,32,30,30,29,30,29,30,30], 2057:[31,32,31,32,31,30,30,30,29,29,30,31],
    2058:[30,32,31,32,31,30,30,30,29,30,29,31], 2059:[31,31,32,31,31,31,30,29,30,29,30,30],
    2060:[31,31,32,32,31,30,30,29,30,29,30,30], 2061:[31,32,31,32,31,30,30,30,29,29,30,31],
    2062:[30,32,31,32,31,31,29,30,29,30,29,31], 2063:[31,31,32,31,31,31,30,29,30,29,30,30],
    2064:[31,31,32,32,31,30,30,29,30,29,30,30], 2065:[31,32,31,32,31,30,30,30,29,29,30,31],
    2066:[31,31,31,32,31,31,29,30,30,29,29,31], 2067:[31,31,32,31,31,31,30,29,30,29,30,30],
    2068:[31,31,32,32,31,30,30,29,30,29,30,30], 2069:[31,32,31,32,31,30,30,30,29,29,30,31],
    2070:[31,31,31,32,31,31,29,30,30,29,30,30], 2071:[31,31,32,31,31,31,30,29,30,29,30,30],
    2072:[31,32,31,32,31,30,30,29,30,29,30,30], 2073:[31,32,31,32,31,30,30,30,29,29,30,31],
    2074:[31,31,31,32,31,31,30,29,30,29,30,30], 2075:[31,31,32,31,31,31,30,29,30,29,30,30],
    2076:[31,32,31,32,31,30,30,30,29,29,30,30], 2077:[31,32,31,32,31,30,30,30,29,30,29,31],
    2078:[31,31,31,32,31,31,30,29,30,29,30,30], 2079:[31,31,32,31,31,31,30,29,30,29,30,30],
    2080:[31,32,31,32,31,30,30,30,29,29,30,30], 2081:[31,32,31,32,31,30,30,30,29,30,29,31],
    2082:[31,31,32,31,31,31,30,29,30,29,30,30], 2083:[31,31,32,31,31,31,30,29,30,29,30,30],
    2084:[31,32,31,32,31,30,30,30,29,29,30,31], 2085:[30,32,31,32,31,30,30,30,29,30,29,31],
    2086:[31,31,32,31,31,31,30,29,30,29,30,30], 2087:[31,31,32,31,31,31,30,30,29,30,30,30],
    2088:[30,31,32,32,30,31,30,30,29,30,30,30], 2089:[30,32,31,32,31,30,30,30,29,30,30,30],
    2090:[30,32,31,32,31,30,30,30,29,30,30,30]
  };

  const BS_MONTHS_EN = ['Baisakh','Jestha','Asar','Shrawan','Bhadra','Aswin','Kartik','Mangsir','Poush','Magh','Falgun','Chaitra'];
  const BS_MONTHS_NP = ['वैशाख','जेठ','असार','श्रावण','भाद्र','आश्विन','कार्तिक','मंसिर','पुष','माघ','फाल्गुन','चैत्र'];
  const AD_MONTHS_EN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const DAYS_EN = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const DAYS_NP = ['आइतबार','सोमबार','मंगलबार','बुधबार','बिहीबार','शुक्रबार','शनिबार'];

  const MS_PER_DAY = 86400000;
  const EPOCH_AD_UTC = Date.UTC(1923, 3, 13); // 1923-04-13 === 1980-01-01 BS

  function toNepaliDigits(val) {
    const map = ['०','१','२','३','४','५','६','७','८','९'];
    return String(val).replace(/\d/g, d => map[d]);
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function adToBs(year, month1, day) {
    const utc = Date.UTC(year, month1 - 1, day);
    const check = new Date(utc);
    if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month1 || check.getUTCDate() !== day) {
      throw new Error('Invalid AD date.');
    }
    let diff = Math.round((utc - EPOCH_AD_UTC) / MS_PER_DAY);
    if (diff < 0) throw new Error('Supported AD range: 1923-04-13 to 2034-04-13.');

    for (let y = 1980; y <= 2090; y++) {
      const months = BS_MONTH_DAYS[y];
      for (let m = 0; m < 12; m++) {
        if (diff < months[m]) {
          return { year: y, month: m + 1, day: diff + 1, weekday: check.getUTCDay(), adUtc: utc };
        }
        diff -= months[m];
      }
    }
    throw new Error('Supported AD range: 1923-04-13 to 2034-04-13.');
  }

  function bsToAd(bsYear, bsMonth1, bsDay) {
    const months = BS_MONTH_DAYS[bsYear];
    if (!months) throw new Error('Supported BS years: 1980 to 2090.');
    if (bsMonth1 < 1 || bsMonth1 > 12) throw new Error('Invalid BS month (1–12).');
    if (bsDay < 1 || bsDay > months[bsMonth1 - 1]) throw new Error(`${BS_MONTHS_EN[bsMonth1 - 1]} ${bsYear} has only ${months[bsMonth1 - 1]} days.`);

    let totalDays = 0;
    for (let y = 1980; y < bsYear; y++) {
      totalDays += BS_MONTH_DAYS[y].reduce((a, b) => a + b, 0);
    }
    for (let m = 0; m < bsMonth1 - 1; m++) totalDays += months[m];
    totalDays += (bsDay - 1);

    const adUtc = EPOCH_AD_UTC + totalDays * MS_PER_DAY;
    const d = new Date(adUtc);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      weekday: d.getUTCDay(),
      adUtc
    };
  }

  function computeAgeBreakdown(fromUtc, toUtc) {
    const earlier = new Date(Math.min(fromUtc, toUtc));
    const later = new Date(Math.max(fromUtc, toUtc));
    let years = later.getUTCFullYear() - earlier.getUTCFullYear();
    let months = later.getUTCMonth() - earlier.getUTCMonth();
    let days = later.getUTCDate() - earlier.getUTCDate();
    if (days < 0) {
      months--;
      const prevMonthDays = new Date(Date.UTC(later.getUTCFullYear(), later.getUTCMonth(), 0)).getUTCDate();
      days = (prevMonthDays - Math.min(earlier.getUTCDate(), prevMonthDays)) + later.getUTCDate();
    }
    if (months < 0) {
      years--;
      months += 12;
    }
    return { years, months, days };
  }

  function computeBsAgeBreakdown(bsA, bsB) {
    const cmp = (bsA.year - bsB.year) || (bsA.month - bsB.month) || (bsA.day - bsB.day);
    const earlier = cmp <= 0 ? bsA : bsB;
    const later = cmp <= 0 ? bsB : bsA;
    let years = later.year - earlier.year;
    let months = later.month - earlier.month;
    let days = later.day - earlier.day;
    if (days < 0) {
      months--;
      let prevM = later.month - 1;
      let prevY = later.year;
      if (prevM < 1) { prevM = 12; prevY--; }
      const prevMonthDays = (BS_MONTH_DAYS[prevY] && BS_MONTH_DAYS[prevY][prevM - 1]) || 30;
      days = (prevMonthDays - Math.min(earlier.day, prevMonthDays)) + later.day;
    }
    if (months < 0) {
      years--;
      months += 12;
    }
    return { years, months, days };
  }

  function parseYMD(str) {
    const clean = String(str || '').trim().replace(/[०-९]/g, ch => '0123456789'['०१२३४५६७८९'.indexOf(ch)]);
    const m = clean.match(/^(\d{4})[-/\s.](\d{1,2})[-/\s.](\d{1,2})$/);
    if (!m) return null;
    return { y: parseInt(m[1], 10), m: parseInt(m[2], 10), d: parseInt(m[3], 10) };
  }

  function mountDateConverter(root) {
    let mode = 'bs-to-ad'; // 'bs-to-ad' | 'ad-to-bs' | 'diff'

    const now = new Date();
    const todayAd = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
    const todayUtc = Date.UTC(todayAd.year, todayAd.month - 1, todayAd.day);
    const todayAdStr = `${todayAd.year}-${pad2(todayAd.month)}-${pad2(todayAd.day)}`;
    let todayBs = { year: 2083, month: 9, day: 12 };
    try { todayBs = adToBs(todayAd.year, todayAd.month, todayAd.day); } catch (_) {}
    const todayBsStr = `${todayBs.year}-${pad2(todayBs.month)}-${pad2(todayBs.day)}`;

    const MIN_AD_UTC = EPOCH_AD_UTC;
    const MAX_AD_UTC = bsToAd(2090, 12, BS_MONTH_DAYS[2090][11]).adUtc;
    const AD_YEARS = Array.from({ length: 2034 - 1923 + 1 }, (_, i) => 1923 + i);
    const BS_YEARS = Object.keys(BS_MONTH_DAYS).map(Number);

    let diffCal = 'ad'; // 'ad' | 'bs'
    const diffState = {
      ad: { from: '2000-01-01', to: todayAdStr },
      bs: { from: '2000-01-01', to: todayBsStr }
    };
    let diffFocusSlot = 'to';

    let lastSyncedAd = { ...todayAd };
    let lastSyncedBs = { ...todayBs };

    const calIconSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';

    root.innerHTML = `
      <div class="workspace-layout">
        <div class="ws-main-card">
          <div class="seg-group" style="margin-bottom:18px;max-width:420px;">
            <button type="button" class="seg-btn active" data-dm="bs-to-ad">BS → AD</button>
            <button type="button" class="seg-btn" data-dm="ad-to-bs">AD → BS</button>
            <button type="button" class="seg-btn" data-dm="diff">Duration</button>
          </div>

          <div id="dc-ad-box" class="hidden">
            <div class="field">
              <label class="field-label"><span>AD Date</span><button type="button" class="btn btn-secondary btn-xs" id="dc-today-ad">Today</button></label>
              <div class="dc-ad-row">
                <div class="dc-masked-wrap">
                  <div class="dc-ghost-mask" id="dc-ad-ghost" aria-hidden="true"><span class="dc-ghost-typed"></span><span class="dc-ghost-rem">0000-00-00 AD</span></div>
                  <input type="text" class="dc-masked-input" id="dc-ad-text" value="" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="10" aria-label="AD Date (YYYY-MM-DD)">
                </div>
                <input type="date" class="input dc-ad-picker" id="dc-ad-picker" value="">
              </div>
            </div>
          </div>

          <div id="dc-bs-box">
            <div class="field dc-date-field">
              <label class="field-label"><span>BS Date</span><button type="button" class="btn btn-secondary btn-xs" id="dc-today-bs">Today</button></label>
              <div class="dc-masked-wrap has-cal">
                <div class="dc-masked-inner">
                  <div class="dc-ghost-mask" id="dc-bs-ghost" aria-hidden="true"><span class="dc-ghost-typed"></span><span class="dc-ghost-rem">0000-00-00 BS</span></div>
                  <input type="text" class="dc-masked-input" id="dc-bs-text" value="" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="10" aria-label="BS Date (YYYY-MM-DD)">
                </div>
                <button type="button" class="dc-cal-btn" id="dc-bs-calbtn" aria-label="Open BS calendar" aria-expanded="false" title="Pick from calendar">${calIconSvg}</button>
              </div>
              <div class="dc-cal-pop hidden" id="dc-bs-pop" role="dialog" aria-label="BS date calendar"></div>
            </div>
          </div>

          <div id="dc-diff-box" class="hidden">
            <div class="dc-diff-cal-bar">
              <div class="seg-group dc-diff-cal-seg">
                <button type="button" class="seg-btn active" data-diff-cal="ad">AD</button>
                <button type="button" class="seg-btn" data-diff-cal="bs">BS</button>
              </div>
            </div>
            <div class="row-2">
              <div class="field dc-date-field" data-diff-slot="from">
                <label class="field-label"><span id="dc-diff-a-lbl">From (AD)</span></label>
                <div class="dc-masked-wrap has-cal">
                  <div class="dc-masked-inner">
                    <div class="dc-ghost-mask" id="dc-diff-a-ghost" aria-hidden="true"><span class="dc-ghost-typed"></span><span class="dc-ghost-rem">0000-00-00 AD</span></div>
                    <input type="text" class="dc-masked-input" id="dc-diff-a" value="2000-01-01" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="10" aria-label="From Date (YYYY-MM-DD)">
                  </div>
                  <button type="button" class="dc-cal-btn" id="dc-diff-a-calbtn" aria-label="Open From calendar" aria-expanded="false" title="Pick from calendar">${calIconSvg}</button>
                </div>
                <div class="dc-cal-pop hidden" id="dc-diff-a-pop" role="dialog" aria-label="From date calendar"></div>
              </div>
              <div class="field dc-date-field" data-diff-slot="to">
                <label class="field-label"><span id="dc-diff-b-lbl">To (AD)</span><button type="button" class="btn btn-secondary btn-xs" id="dc-diff-today">Today</button></label>
                <div class="dc-masked-wrap has-cal">
                  <div class="dc-masked-inner">
                    <div class="dc-ghost-mask" id="dc-diff-b-ghost" aria-hidden="true"><span class="dc-ghost-typed"></span><span class="dc-ghost-rem">0000-00-00 AD</span></div>
                    <input type="text" class="dc-masked-input" id="dc-diff-b" value="${todayAdStr}" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="10" aria-label="To Date (YYYY-MM-DD)">
                  </div>
                  <button type="button" class="dc-cal-btn" id="dc-diff-b-calbtn" aria-label="Open To calendar" aria-expanded="false" title="Pick from calendar">${calIconSvg}</button>
                </div>
                <div class="dc-cal-pop align-right hidden" id="dc-diff-b-pop" role="dialog" aria-label="To date calendar"></div>
              </div>
            </div>
          </div>

          <button type="button" class="btn btn-primary btn-lg" id="dc-convert-btn" style="margin-top:4px;">Convert</button>

          <div id="dc-result-area" style="margin-top:20px;"></div>
        </div>

        <div class="ws-panel-card">
          <div class="dc-cals-stack">
            <div id="dc-ad-cal"></div>
            <div id="dc-bs-cal"></div>
          </div>
        </div>
      </div>
    `;

    const bsCalBtn = root.querySelector('#dc-bs-calbtn');
    const bsPopEl = root.querySelector('#dc-bs-pop');
    const bsTextEl = root.querySelector('#dc-bs-text');
    const adTextEl = root.querySelector('#dc-ad-text');
    const adGhostEl = root.querySelector('#dc-ad-ghost');
    const bsGhostEl = root.querySelector('#dc-bs-ghost');
    const adPickEl = root.querySelector('#dc-ad-picker');
    const diffAEl = root.querySelector('#dc-diff-a');
    const diffBEl = root.querySelector('#dc-diff-b');
    const diffAGhostEl = root.querySelector('#dc-diff-a-ghost');
    const diffBGhostEl = root.querySelector('#dc-diff-b-ghost');
    const diffALblEl = root.querySelector('#dc-diff-a-lbl');
    const diffBLblEl = root.querySelector('#dc-diff-b-lbl');
    const diffACalBtn = root.querySelector('#dc-diff-a-calbtn');
    const diffBCalBtn = root.querySelector('#dc-diff-b-calbtn');
    const diffAPopEl = root.querySelector('#dc-diff-a-pop');
    const diffBPopEl = root.querySelector('#dc-diff-b-pop');
    const resArea = root.querySelector('#dc-result-area');
    const adCalEl = root.querySelector('#dc-ad-cal');
    const bsCalEl = root.querySelector('#dc-bs-cal');

    const updateGhostMask = (inputEl, ghostEl, suffix) => {
      if (!ghostEl) return;
      const val = inputEl.value || '';
      const template = `0000-00-00 ${suffix}`;
      let rem = '';
      if (!val) {
        rem = template;
      } else if (/^\d{0,4}(-\d{0,2}(-\d{0,2})?)?$/.test(val) && val.length <= 10) {
        rem = template.slice(val.length);
      } else if (parseYMD(val)) {
        rem = ` ${suffix}`;
      }
      ghostEl.querySelector('.dc-ghost-typed').textContent = val;
      ghostEl.querySelector('.dc-ghost-rem').textContent = rem;
    };

    const formatTypedDate = (inputEl, prevVal, inputType) => {
      let raw = (inputEl.value || '').replace(/[०-९]/g, ch => '0123456789'['०१२३४५६७८९'.indexOf(ch)]);
      const isDeleting = (inputType && inputType.startsWith('delete')) || raw.length < prevVal.length;
      const caretRaw = inputEl.selectionStart ?? raw.length;
      const atEnd = caretRaw === raw.length;

      // Support single-digit month followed by separator when typing on desktop (e.g. 2053-5- -> 2053-05-)
      // and single-digit month/day normalization on paste (e.g. 1999-9-9 -> 1999-09-09)
      if (!isDeleting) {
        if (inputType === 'insertFromPaste') {
          const fullShort = raw.match(/^(\d{4})[-/.\s](\d{1,2})[-/.\s](\d{1,2})$/);
          if (fullShort) raw = `${fullShort[1]}-${pad2(fullShort[2])}-${pad2(fullShort[3])}`;
        } else {
          const singleMonth = raw.match(/^(\d{4})-(\d)[-/.\s]$/);
          if (singleMonth) raw = `${singleMonth[1]}-0${singleMonth[2]}-`;
        }
      }

      const digitsBefore = raw.slice(0, caretRaw).replace(/\D/g, '').length;
      const digits = raw.replace(/\D/g, '').slice(0, 8);

      let formatted = '';
      if (isDeleting) {
        if (digits.length <= 4) formatted = digits;
        else if (digits.length <= 6) formatted = `${digits.slice(0, 4)}-${digits.slice(4)}`;
        else formatted = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
      } else {
        if (digits.length < 4) formatted = digits;
        else if (digits.length === 4) formatted = `${digits}-`;
        else if (digits.length < 6) formatted = `${digits.slice(0, 4)}-${digits.slice(4)}`;
        else if (digits.length === 6) formatted = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-`;
        else formatted = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
      }

      inputEl.value = formatted;

      let nextCaret = formatted.length;
      if (!atEnd) {
        let seen = 0;
        nextCaret = 0;
        while (nextCaret < formatted.length && seen < digitsBefore) {
          if (/\d/.test(formatted[nextCaret])) seen++;
          nextCaret++;
        }
        if (!isDeleting && formatted[nextCaret] === '-') nextCaret++;
      }
      try { inputEl.setSelectionRange(nextCaret, nextCaret); } catch (_) {}
      return formatted;
    };

    const applyPickedDate = (adRes, bsRes, preferMode) => {
      const adIso = `${adRes.year}-${pad2(adRes.month)}-${pad2(adRes.day)}`;
      const bsIso = `${bsRes.year}-${pad2(bsRes.month)}-${pad2(bsRes.day)}`;
      if (mode === 'diff') {
        mode = preferMode;
        root.querySelectorAll('[data-dm]').forEach(b => b.classList.toggle('active', b.dataset.dm === mode));
        root.querySelector('#dc-ad-box').classList.toggle('hidden', mode !== 'ad-to-bs');
        root.querySelector('#dc-bs-box').classList.toggle('hidden', mode !== 'bs-to-ad');
        root.querySelector('#dc-diff-box').classList.add('hidden');
        root.querySelector('#dc-convert-btn').textContent = 'Convert';
      }
      if (mode === 'ad-to-bs') {
        adTextEl.value = adIso;
        adPickEl.value = adIso;
        prevAdVal = adIso;
        updateGhostMask(adTextEl, adGhostEl, 'AD');
      } else {
        bsTextEl.value = bsIso;
        prevBsVal = bsIso;
        updateGhostMask(bsTextEl, bsGhostEl, 'BS');
      }
      renderResult(true);
    };

    const renderMiniAdCalendar = (adObj) => {
      if (!adCalEl || !adObj) return;
      const daysInMonth = new Date(Date.UTC(adObj.year, adObj.month, 0)).getUTCDate();
      const startDow = new Date(Date.UTC(adObj.year, adObj.month - 1, 1)).getUTCDay();
      const cells = [];
      for (let i = 0; i < startDow; i++) cells.push('<span class="cal-cell empty"></span>');
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = (startDow + d - 1) % 7;
        const isSel = d === adObj.day;
        const isSat = dow === 6;
        cells.push(`<button type="button" class="cal-cell ${isSel ? 'active' : ''} ${isSat ? 'sat' : ''}" data-ad-cd="${d}">${d}</button>`);
      }
      adCalEl.innerHTML = `
        <div class="bs-mini-cal">
          <div class="bs-cal-head">
            <span>${AD_MONTHS_EN[adObj.month - 1]} ${adObj.year} AD</span>
            <span class="bs-cal-np">Gregorian</span>
          </div>
          <div class="bs-cal-grid bs-cal-dow"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span class="sat">S</span></div>
          <div class="bs-cal-grid">${cells.join('')}</div>
        </div>
      `;
      adCalEl.querySelectorAll('[data-ad-cd]').forEach(btn => btn.addEventListener('click', () => {
        const day = parseInt(btn.dataset.adCd, 10);
        try {
          const bsRes = adToBs(adObj.year, adObj.month, day);
          applyPickedDate({ year: adObj.year, month: adObj.month, day }, bsRes, 'ad-to-bs');
        } catch (err) {
          showToast(err.message, 'warning');
        }
      }));
    };

    const renderMiniBsCalendar = (bsObj) => {
      if (!bsCalEl || !bsObj || !BS_MONTH_DAYS[bsObj.year]) return;
      const daysInMonth = BS_MONTH_DAYS[bsObj.year][bsObj.month - 1];
      const firstAd = bsToAd(bsObj.year, bsObj.month, 1);
      const startDow = firstAd.weekday;
      const cells = [];
      for (let i = 0; i < startDow; i++) cells.push('<span class="cal-cell empty"></span>');
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = (startDow + d - 1) % 7;
        const isSel = d === bsObj.day;
        const isSat = dow === 6;
        cells.push(`<button type="button" class="cal-cell ${isSel ? 'active' : ''} ${isSat ? 'sat' : ''}" data-cd="${d}">${d}</button>`);
      }
      bsCalEl.innerHTML = `
        <div class="bs-mini-cal">
          <div class="bs-cal-head">
            <span>${BS_MONTHS_EN[bsObj.month - 1]} ${bsObj.year} BS</span>
            <span class="bs-cal-np">${BS_MONTHS_NP[bsObj.month - 1]} ${toNepaliDigits(bsObj.year)}</span>
          </div>
          <div class="bs-cal-grid bs-cal-dow"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span class="sat">S</span></div>
          <div class="bs-cal-grid">${cells.join('')}</div>
        </div>
      `;
      bsCalEl.querySelectorAll('[data-cd]').forEach(btn => btn.addEventListener('click', () => {
        const day = parseInt(btn.dataset.cd, 10);
        try {
          const adRes = bsToAd(bsObj.year, bsObj.month, day);
          applyPickedDate(adRes, { year: bsObj.year, month: bsObj.month, day }, 'bs-to-ad');
        } catch (err) {
          showToast(err.message, 'warning');
        }
      }));
    };

    const renderSyncedCalendars = (adObj, bsObj) => {
      lastSyncedAd = { ...adObj };
      lastSyncedBs = { ...bsObj };
      renderMiniAdCalendar(adObj);
      renderMiniBsCalendar(bsObj);
    };

    const renderResult = (showErrors = false) => {
      try {
        if (mode === 'diff') {
          const valA = diffAEl.value.trim(), valB = diffBEl.value.trim();
          if (!valA || !valB) {
            if (showErrors) throw new Error('Enter both From and To dates');
            resArea.innerHTML = '';
            return;
          }
          const pA = parseYMD(valA), pB = parseYMD(valB);
          if (!pA || !pB) {
            if (showErrors) throw new Error('Enter valid dates (YYYY-MM-DD)');
            resArea.innerHTML = '';
            return;
          }

          let absDays, span, startLabel, startVal, startSub, endLabel, endVal, endSub, copyText;
          let syncAdObj, syncBsObj;

          if (diffCal === 'ad') {
            const rA = adToBs(pA.y, pA.m, pA.d), rB = adToBs(pB.y, pB.m, pB.d);
            absDays = Math.abs(Math.round((rB.adUtc - rA.adUtc) / MS_PER_DAY));
            span = computeAgeBreakdown(rA.adUtc, rB.adUtc);
            startLabel = 'Start BS';
            startVal = `${rA.day} ${BS_MONTHS_EN[rA.month - 1]} ${rA.year} BS`;
            startSub = DAYS_EN[rA.weekday];
            endLabel = 'End BS';
            endVal = `${rB.day} ${BS_MONTHS_EN[rB.month - 1]} ${rB.year} BS`;
            endSub = DAYS_EN[rB.weekday];
            copyText = `${valA} AD (${startVal}) to ${valB} AD (${endVal}) = ${absDays} days (${span.years}y ${span.months}m ${span.days}d)`;
            syncAdObj = diffFocusSlot === 'from' ? { year: pA.y, month: pA.m, day: pA.d } : { year: pB.y, month: pB.m, day: pB.d };
            syncBsObj = diffFocusSlot === 'from' ? { year: rA.year, month: rA.month, day: rA.day } : { year: rB.year, month: rB.month, day: rB.day };
          } else {
            const rA = bsToAd(pA.y, pA.m, pA.d), rB = bsToAd(pB.y, pB.m, pB.d);
            absDays = Math.abs(Math.round((rB.adUtc - rA.adUtc) / MS_PER_DAY));
            span = computeBsAgeBreakdown({ year: pA.y, month: pA.m, day: pA.d }, { year: pB.y, month: pB.m, day: pB.d });
            startLabel = 'Start AD';
            startVal = `${rA.day} ${AD_MONTHS_EN[rA.month - 1]} ${rA.year} AD`;
            startSub = DAYS_EN[rA.weekday];
            endLabel = 'End AD';
            endVal = `${rB.day} ${AD_MONTHS_EN[rB.month - 1]} ${rB.year} AD`;
            endSub = DAYS_EN[rB.weekday];
            copyText = `${valA} BS (${startVal}) to ${valB} BS (${endVal}) = ${absDays} days (${span.years}y ${span.months}m ${span.days}d)`;
            syncAdObj = diffFocusSlot === 'from' ? { year: rA.year, month: rA.month, day: rA.day } : { year: rB.year, month: rB.month, day: rB.day };
            syncBsObj = diffFocusSlot === 'from' ? { year: pA.y, month: pA.m, day: pA.d } : { year: pB.y, month: pB.m, day: pB.d };
          }

          const weeks = Math.floor(absDays / 7), remDays = absDays % 7;

          resArea.innerHTML = `
            <div class="date-result-card">
              <div class="date-result-top">
                <div>
                  <div class="date-result-badge">Date Duration (${diffCal.toUpperCase()})</div>
                  <div class="date-result-main">${absDays.toLocaleString('en-US')} Days</div>
                  <div class="date-result-code">${span.years}y ${span.months}m ${span.days}d · ${weeks.toLocaleString()}w ${remDays}d</div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" id="dc-copy-btn">Copy</button>
              </div>
              <div class="date-metrics-grid">
                <div class="date-metric"><div class="date-metric-k">${startLabel}</div><div class="date-metric-v" style="font-size:0.96rem;">${escapeHtml(startVal)}</div><div class="date-metric-s">${startSub}</div></div>
                <div class="date-metric"><div class="date-metric-k">${endLabel}</div><div class="date-metric-v" style="font-size:0.96rem;">${escapeHtml(endVal)}</div><div class="date-metric-s">${endSub}</div></div>
                <div class="date-metric"><div class="date-metric-k">Hours</div><div class="date-metric-v" style="font-size:0.96rem;">${(absDays * 24).toLocaleString()}</div><div class="date-metric-s">${(absDays * 1440).toLocaleString()} min</div></div>
              </div>
            </div>
          `;
          resArea.querySelector('#dc-copy-btn').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(copyText); showToast('Copied', 'success', 1600); } catch (_) {}
          });
          renderSyncedCalendars(syncAdObj, syncBsObj);
          return;
        }

        const activeVal = (mode === 'ad-to-bs' ? adTextEl.value : bsTextEl.value).trim();
        if (!activeVal) {
          resArea.innerHTML = '';
          renderSyncedCalendars(lastSyncedAd, lastSyncedBs);
          if (showErrors) (mode === 'ad-to-bs' ? adTextEl : bsTextEl).focus();
          return;
        }

        let adObj, bsObj, weekday, adUtc;
        if (mode === 'ad-to-bs') {
          const parsed = parseYMD(activeVal);
          if (!parsed) {
            if (showErrors) throw new Error('Enter a valid date (YYYY-MM-DD)');
            resArea.innerHTML = '';
            return;
          }
          const res = adToBs(parsed.y, parsed.m, parsed.d);
          adObj = { year: parsed.y, month: parsed.m, day: parsed.d };
          bsObj = { year: res.year, month: res.month, day: res.day };
          weekday = res.weekday;
          adUtc = res.adUtc;
        } else {
          const parsed = parseYMD(activeVal);
          if (!parsed) {
            if (showErrors) throw new Error('Enter a valid date (YYYY-MM-DD)');
            resArea.innerHTML = '';
            return;
          }
          const res = bsToAd(parsed.y, parsed.m, parsed.d);
          bsObj = { year: parsed.y, month: parsed.m, day: parsed.d };
          adObj = { year: res.year, month: res.month, day: res.day };
          weekday = res.weekday;
          adUtc = res.adUtc;
        }

        const diffDays = Math.round((todayUtc - adUtc) / MS_PER_DAY);
        const absDays = Math.abs(diffDays);
        const span = computeAgeBreakdown(adUtc, todayUtc);
        const spanText = `${span.years}y ${span.months}m ${span.days}d`;
        const elapsedLabel = diffDays === 0
          ? 'Today (0 days)'
          : diffDays > 0
            ? `${absDays.toLocaleString('en-US')} days passed`
            : `${absDays.toLocaleString('en-US')} days remaining`;

        // Next birthday/anniversary countdown for past dates
        let nextAnnivText = '';
        if (diffDays > 0) {
          let nextYr = now.getFullYear();
          let nextUtc = Date.UTC(nextYr, adObj.month - 1, adObj.day);
          if (nextUtc < todayUtc) nextUtc = Date.UTC(nextYr + 1, adObj.month - 1, adObj.day);
          const until = Math.round((nextUtc - todayUtc) / MS_PER_DAY);
          nextAnnivText = until === 0 ? '🎉 Today!' : `Next in ${until}d`;
        }

        const bsIso = `${bsObj.year}-${pad2(bsObj.month)}-${pad2(bsObj.day)}`;
        const adIso = `${adObj.year}-${pad2(adObj.month)}-${pad2(adObj.day)}`;
        const bsLong = `${bsObj.day} ${BS_MONTHS_EN[bsObj.month - 1]} ${bsObj.year} BS`;
        const bsNep = `${toNepaliDigits(bsObj.day)} ${BS_MONTHS_NP[bsObj.month - 1]} ${toNepaliDigits(bsObj.year)}`;
        const adLong = `${adObj.day} ${AD_MONTHS_EN[adObj.month - 1]} ${adObj.year} AD`;

        const primaryTitle = mode === 'ad-to-bs' ? bsLong : adLong;
        const primaryCode = mode === 'ad-to-bs' ? `${bsIso} BS · ${bsNep}` : `${adIso} AD`;
        const copyText = mode === 'ad-to-bs'
          ? `${adIso} AD = ${bsIso} BS (${bsLong}), ${DAYS_EN[weekday]} — ${elapsedLabel} (${spanText})`
          : `${bsIso} BS = ${adIso} AD (${adLong}), ${DAYS_EN[weekday]} — ${elapsedLabel} (${spanText})`;

        resArea.innerHTML = `
          <div class="date-result-card">
            <div class="date-result-top">
              <div>
                <div class="date-result-badge">${mode === 'ad-to-bs' ? 'Bikram Sambat (BS)' : 'Gregorian (AD)'}</div>
                <div class="date-result-main">${escapeHtml(primaryTitle)}</div>
                <div class="date-result-code">${escapeHtml(primaryCode)}</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="dc-copy-btn">Copy</button>
            </div>
            <div class="date-metrics-grid">
              <div class="date-metric">
                <div class="date-metric-k">Day</div>
                <div class="date-metric-v">${DAYS_EN[weekday]}</div>
                <div class="date-metric-s">${DAYS_NP[weekday]}</div>
              </div>
              <div class="date-metric">
                <div class="date-metric-k">${diffDays >= 0 ? 'Days Passed' : 'Days Remaining'}</div>
                <div class="date-metric-v">${absDays.toLocaleString('en-US')}</div>
                <div class="date-metric-s">${escapeHtml(spanText)}${nextAnnivText ? ` · ${nextAnnivText}` : ''}</div>
              </div>
              <div class="date-metric">
                <div class="date-metric-k">${mode === 'ad-to-bs' ? 'AD' : 'BS'}</div>
                <div class="date-metric-v" style="font-size:1rem;">${mode === 'ad-to-bs' ? adIso : bsIso}</div>
                <div class="date-metric-s">${mode === 'ad-to-bs' ? adLong : bsLong}</div>
              </div>
            </div>
          </div>
        `;
        resArea.querySelector('#dc-copy-btn').addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(copyText); showToast('Copied', 'success', 1600); } catch (_) {}
        });
        renderSyncedCalendars(adObj, bsObj);
      } catch (err) {
        if (showErrors) {
          resArea.innerHTML = `<div class="file-pill-bar" style="border-color:var(--danger);color:var(--danger);">${escapeHtml(err.message)}</div>`;
        } else {
          resArea.innerHTML = '';
        }
      }
    };

    let prevAdVal = '';
    let prevBsVal = '';
    const prevDiffVal = { from: diffState.ad.from, to: diffState.ad.to };
    let openDiffSlot = null;

    const diffSlotMeta = (slot) => slot === 'from'
      ? { input: diffAEl, ghost: diffAGhostEl, btn: diffACalBtn, pop: diffAPopEl }
      : { input: diffBEl, ghost: diffBGhostEl, btn: diffBCalBtn, pop: diffBPopEl };

    const closeDiffPopovers = () => {
      openDiffSlot = null;
      [diffAPopEl, diffBPopEl, bsPopEl].forEach(p => p.classList.add('hidden'));
      [diffACalBtn, diffBCalBtn, bsCalBtn].forEach(b => b.setAttribute('aria-expanded', 'false'));
    };

    const clampDiffView = (cal, y, m) => {
      if (cal === 'ad') {
        let cy = Math.min(2034, Math.max(1923, y));
        let cm = Math.min(12, Math.max(1, m));
        if (cy === 1923 && cm < 4) cm = 4;
        if (cy === 2034 && cm > 4) cm = 4;
        return { y: cy, m: cm };
      }
      return { y: Math.min(2090, Math.max(1980, y)), m: Math.min(12, Math.max(1, m)) };
    };

    const setDiffSlotValue = (slot, iso) => {
      const { input, ghost } = diffSlotMeta(slot);
      input.value = iso;
      prevDiffVal[slot] = iso;
      diffState[diffCal][slot] = iso;
      diffFocusSlot = slot;
      updateGhostMask(input, ghost, diffCal.toUpperCase());
    };

    const renderDiffPopover = (slot, rawY, rawM) => {
      const { input, pop } = diffSlotMeta(slot);
      const { y: viewY, m: viewM } = clampDiffView(diffCal, rawY, rawM);
      const selected = parseYMD(input.value);
      const isAd = diffCal === 'ad';

      const canPrev = isAd ? (viewY > 1923 || viewM > 4) : (viewY > 1980 || viewM > 1);
      const canNext = isAd ? (viewY < 2034 || viewM < 4) : (viewY < 2090 || viewM < 12);

      const monthNames = isAd ? AD_MONTHS_EN : BS_MONTHS_EN;
      const monthOpts = monthNames.map((mn, i) => {
        const mIdx = i + 1;
        const outOfBounds = isAd && ((viewY === 1923 && mIdx < 4) || (viewY === 2034 && mIdx > 4));
        return `<option value="${mIdx}" ${mIdx === viewM ? 'selected' : ''} ${outOfBounds ? 'disabled' : ''}>${mn}</option>`;
      }).join('');

      const yearsList = isAd ? AD_YEARS : BS_YEARS;
      const yearOpts = yearsList.map(yr => `<option value="${yr}" ${yr === viewY ? 'selected' : ''}>${yr}</option>`).join('');

      let daysInMonth, startDow;
      if (isAd) {
        daysInMonth = new Date(Date.UTC(viewY, viewM, 0)).getUTCDate();
        startDow = new Date(Date.UTC(viewY, viewM - 1, 1)).getUTCDay();
      } else {
        daysInMonth = BS_MONTH_DAYS[viewY][viewM - 1];
        startDow = bsToAd(viewY, viewM, 1).weekday;
      }

      const cells = [];
      for (let i = 0; i < startDow; i++) cells.push('<span class="cal-cell empty"></span>');
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = (startDow + d - 1) % 7;
        const isSat = dow === 6;
        const isSel = selected && selected.y === viewY && selected.m === viewM && selected.d === d;
        const isToday = isAd
          ? (todayAd.year === viewY && todayAd.month === viewM && todayAd.day === d)
          : (todayBs.year === viewY && todayBs.month === viewM && todayBs.day === d);
        let disabled = false;
        if (isAd) {
          const utc = Date.UTC(viewY, viewM - 1, d);
          if (utc < MIN_AD_UTC || utc > MAX_AD_UTC) disabled = true;
        }
        cells.push(`<button type="button" class="cal-cell ${isSel ? 'active' : ''} ${isToday ? 'is-today' : ''} ${isSat ? 'sat' : ''}" data-pop-d="${d}" ${disabled ? 'disabled' : ''}>${d}</button>`);
      }

      pop.innerHTML = `
        <div class="dc-cal-pop-nav">
          <button type="button" class="dc-cal-nav-btn" data-pop-nav="-1" aria-label="Previous month" ${canPrev ? '' : 'disabled'}>‹</button>
          <select class="dc-cal-pop-sel" data-pop-m aria-label="Month">${monthOpts}</select>
          <select class="dc-cal-pop-sel" data-pop-y aria-label="Year">${yearOpts}</select>
          <button type="button" class="dc-cal-nav-btn" data-pop-nav="1" aria-label="Next month" ${canNext ? '' : 'disabled'}>›</button>
        </div>
        <div class="bs-cal-grid bs-cal-dow"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span class="sat">S</span></div>
        <div class="bs-cal-grid">${cells.join('')}</div>
        <div class="dc-cal-pop-foot">
          <span>${isAd ? '1923–2034 AD' : '1980–2090 BS'}</span>
          <button type="button" class="btn btn-secondary btn-xs" data-pop-today>Today</button>
        </div>
      `;

      pop.querySelectorAll('[data-pop-nav]').forEach(navBtn => navBtn.addEventListener('click', e => {
        e.stopPropagation();
        const delta = parseInt(navBtn.dataset.popNav, 10);
        let nextM = viewM + delta, nextY = viewY;
        if (nextM < 1) { nextM = 12; nextY--; }
        else if (nextM > 12) { nextM = 1; nextY++; }
        renderDiffPopover(slot, nextY, nextM);
      }));

      pop.querySelector('[data-pop-m]').addEventListener('change', e => {
        e.stopPropagation();
        renderDiffPopover(slot, viewY, parseInt(e.target.value, 10));
      });
      pop.querySelector('[data-pop-y]').addEventListener('change', e => {
        e.stopPropagation();
        renderDiffPopover(slot, parseInt(e.target.value, 10), viewM);
      });

      pop.querySelectorAll('[data-pop-d]').forEach(dayBtn => dayBtn.addEventListener('click', e => {
        e.stopPropagation();
        const day = parseInt(dayBtn.dataset.popD, 10);
        setDiffSlotValue(slot, `${viewY}-${pad2(viewM)}-${pad2(day)}`);
        closeDiffPopovers();
        renderResult(true);
      }));

      pop.querySelector('[data-pop-today]').addEventListener('click', e => {
        e.stopPropagation();
        setDiffSlotValue(slot, isAd ? todayAdStr : todayBsStr);
        closeDiffPopovers();
        renderResult(true);
      });
    };

    const toggleDiffPopover = (slot) => {
      if (openDiffSlot === slot) {
        closeDiffPopovers();
        return;
      }
      closeDiffPopovers();
      openDiffSlot = slot;
      const { input, btn, pop } = diffSlotMeta(slot);
      const parsed = parseYMD(input.value);
      const fallback = diffCal === 'ad' ? todayAd : todayBs;
      const initY = parsed ? parsed.y : fallback.year;
      const initM = parsed ? parsed.m : fallback.month;
      renderDiffPopover(slot, initY, initM);
      pop.classList.remove('hidden');
      btn.setAttribute('aria-expanded', 'true');
    };

    [diffAPopEl, diffBPopEl].forEach(pop => pop.addEventListener('click', e => e.stopPropagation()));
    diffACalBtn.addEventListener('click', e => { e.stopPropagation(); toggleDiffPopover('from'); });
    diffBCalBtn.addEventListener('click', e => { e.stopPropagation(); toggleDiffPopover('to'); });

    const onDocClick = (e) => {
      if (!root.isConnected) {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKeydown);
        return;
      }
      if (!e.target.closest('.dc-date-field')) closeDiffPopovers();
    };
    const onDocKeydown = (e) => {
      if (!root.isConnected) {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKeydown);
        return;
      }
      if (e.key === 'Escape') closeDiffPopovers();
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKeydown);

    root.querySelectorAll('[data-dm]').forEach(btn => btn.addEventListener('click', () => {
      closeDiffPopovers();
      root.querySelectorAll('[data-dm]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      mode = btn.dataset.dm;
      root.querySelector('#dc-ad-box').classList.toggle('hidden', mode !== 'ad-to-bs');
      root.querySelector('#dc-bs-box').classList.toggle('hidden', mode !== 'bs-to-ad');
      root.querySelector('#dc-diff-box').classList.toggle('hidden', mode !== 'diff');
      root.querySelector('#dc-convert-btn').textContent = mode === 'diff' ? 'Calculate' : 'Convert';
      renderResult(false);
    }));

    root.querySelectorAll('[data-diff-cal]').forEach(btn => btn.addEventListener('click', () => {
      const nextCal = btn.dataset.diffCal;
      if (nextCal === diffCal) return;
      diffState[diffCal].from = diffAEl.value;
      diffState[diffCal].to = diffBEl.value;
      diffCal = nextCal;
      closeDiffPopovers();
      root.querySelectorAll('[data-diff-cal]').forEach(b => b.classList.toggle('active', b.dataset.diffCal === diffCal));
      const suffix = diffCal.toUpperCase();
      diffALblEl.textContent = `From (${suffix})`;
      diffBLblEl.textContent = `To (${suffix})`;
      diffAEl.value = diffState[diffCal].from;
      diffBEl.value = diffState[diffCal].to;
      prevDiffVal.from = diffAEl.value;
      prevDiffVal.to = diffBEl.value;
      updateGhostMask(diffAEl, diffAGhostEl, suffix);
      updateGhostMask(diffBEl, diffBGhostEl, suffix);
      renderResult(false);
    }));

    const wireDiffInput = (slot) => {
      const { input, ghost } = diffSlotMeta(slot);
      input.addEventListener('focus', () => { diffFocusSlot = slot; });
      input.addEventListener('input', e => {
        const formatted = formatTypedDate(input, prevDiffVal[slot], e.inputType);
        prevDiffVal[slot] = formatted;
        diffState[diffCal][slot] = formatted;
        diffFocusSlot = slot;
        updateGhostMask(input, ghost, diffCal.toUpperCase());
        const dA = diffAEl.value.replace(/\D/g, '').length;
        const dB = diffBEl.value.replace(/\D/g, '').length;
        if (dA === 8 && dB === 8) {
          renderResult(true);
        } else {
          resArea.innerHTML = '';
        }
      });
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          closeDiffPopovers();
          const p = parseYMD(input.value);
          if (p) setDiffSlotValue(slot, `${p.y}-${pad2(p.m)}-${pad2(p.d)}`);
          renderResult(true);
        }
      });
    };
    wireDiffInput('from');
    wireDiffInput('to');

    root.querySelector('#dc-diff-today').addEventListener('click', () => {
      closeDiffPopovers();
      setDiffSlotValue('to', diffCal === 'ad' ? todayAdStr : todayBsStr);
      renderResult(true);
    });

    adPickEl.addEventListener('change', () => {
      adTextEl.value = adPickEl.value;
      prevAdVal = adTextEl.value;
      updateGhostMask(adTextEl, adGhostEl, 'AD');
      renderResult(true);
    });

    adTextEl.addEventListener('input', e => {
      const formatted = formatTypedDate(adTextEl, prevAdVal, e.inputType);
      prevAdVal = formatted;
      updateGhostMask(adTextEl, adGhostEl, 'AD');
      const digits = formatted.replace(/\D/g, '');
      if (digits.length === 8) {
        adPickEl.value = formatted;
        renderResult(true);
      } else {
        if (!digits.length) adPickEl.value = '';
        resArea.innerHTML = '';
      }
    });

    adTextEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const p = parseYMD(adTextEl.value);
        if (p) {
          const iso = `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
          adTextEl.value = iso; prevAdVal = iso; adPickEl.value = iso;
          updateGhostMask(adTextEl, adGhostEl, 'AD');
        }
        renderResult(true);
      }
    });

    bsTextEl.addEventListener('input', e => {
      const formatted = formatTypedDate(bsTextEl, prevBsVal, e.inputType);
      prevBsVal = formatted;
      updateGhostMask(bsTextEl, bsGhostEl, 'BS');
      const digits = formatted.replace(/\D/g, '');
      if (digits.length === 8) {
        renderResult(true);
      } else {
        resArea.innerHTML = '';
      }
    });

    bsTextEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const p = parseYMD(bsTextEl.value);
        if (p) {
          const iso = `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
          bsTextEl.value = iso; prevBsVal = iso;
          updateGhostMask(bsTextEl, bsGhostEl, 'BS');
        }
        renderResult(true);
      }
    });

    const setBsValue = (iso) => {
      bsTextEl.value = iso;
      prevBsVal = iso;
      updateGhostMask(bsTextEl, bsGhostEl, 'BS');
      renderResult(true);
    };

    const renderBsPopover = (rawY, rawM) => {
      const { y: viewY, m: viewM } = clampDiffView('bs', rawY, rawM);
      const selected = parseYMD(bsTextEl.value);
      const canPrev = viewY > 1980 || viewM > 1;
      const canNext = viewY < 2090 || viewM < 12;
      const monthOpts = BS_MONTHS_EN.map((mn, i) => `<option value="${i + 1}" ${i + 1 === viewM ? 'selected' : ''}>${mn}</option>`).join('');
      const yearOpts = BS_YEARS.map(yr => `<option value="${yr}" ${yr === viewY ? 'selected' : ''}>${yr}</option>`).join('');
      const daysInMonth = BS_MONTH_DAYS[viewY][viewM - 1];
      const startDow = bsToAd(viewY, viewM, 1).weekday;

      const cells = [];
      for (let i = 0; i < startDow; i++) cells.push('<span class="cal-cell empty"></span>');
      for (let d = 1; d <= daysInMonth; d++) {
        const isSat = (startDow + d - 1) % 7 === 6;
        const isSel = selected && selected.y === viewY && selected.m === viewM && selected.d === d;
        const isToday = todayBs.year === viewY && todayBs.month === viewM && todayBs.day === d;
        cells.push(`<button type="button" class="cal-cell ${isSel ? 'active' : ''} ${isToday ? 'is-today' : ''} ${isSat ? 'sat' : ''}" data-pop-d="${d}">${d}</button>`);
      }

      bsPopEl.innerHTML = `
        <div class="dc-cal-pop-nav">
          <button type="button" class="dc-cal-nav-btn" data-pop-nav="-1" aria-label="Previous month" ${canPrev ? '' : 'disabled'}>‹</button>
          <select class="dc-cal-pop-sel" data-pop-m aria-label="Month">${monthOpts}</select>
          <select class="dc-cal-pop-sel" data-pop-y aria-label="Year">${yearOpts}</select>
          <button type="button" class="dc-cal-nav-btn" data-pop-nav="1" aria-label="Next month" ${canNext ? '' : 'disabled'}>›</button>
        </div>
        <div class="bs-cal-grid bs-cal-dow"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span class="sat">S</span></div>
        <div class="bs-cal-grid">${cells.join('')}</div>
        <div class="dc-cal-pop-foot">
          <span>1980–2090 BS</span>
          <button type="button" class="btn btn-secondary btn-xs" data-pop-today>Today</button>
        </div>
      `;

      bsPopEl.querySelectorAll('[data-pop-nav]').forEach(navBtn => navBtn.addEventListener('click', e => {
        e.stopPropagation();
        const delta = parseInt(navBtn.dataset.popNav, 10);
        let nextM = viewM + delta, nextY = viewY;
        if (nextM < 1) { nextM = 12; nextY--; }
        else if (nextM > 12) { nextM = 1; nextY++; }
        renderBsPopover(nextY, nextM);
      }));
      bsPopEl.querySelector('[data-pop-m]').addEventListener('change', e => {
        e.stopPropagation();
        renderBsPopover(viewY, parseInt(e.target.value, 10));
      });
      bsPopEl.querySelector('[data-pop-y]').addEventListener('change', e => {
        e.stopPropagation();
        renderBsPopover(parseInt(e.target.value, 10), viewM);
      });
      bsPopEl.querySelectorAll('[data-pop-d]').forEach(dayBtn => dayBtn.addEventListener('click', e => {
        e.stopPropagation();
        closeDiffPopovers();
        setBsValue(`${viewY}-${pad2(viewM)}-${pad2(parseInt(dayBtn.dataset.popD, 10))}`);
      }));
      bsPopEl.querySelector('[data-pop-today]').addEventListener('click', e => {
        e.stopPropagation();
        closeDiffPopovers();
        setBsValue(todayBsStr);
      });
    };

    bsPopEl.addEventListener('click', e => e.stopPropagation());
    bsCalBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (!bsPopEl.classList.contains('hidden')) { closeDiffPopovers(); return; }
      closeDiffPopovers();
      const parsed = parseYMD(bsTextEl.value);
      const ok = parsed && BS_MONTH_DAYS[parsed.y];
      renderBsPopover(ok ? parsed.y : todayBs.year, ok ? parsed.m : todayBs.month);
      bsPopEl.classList.remove('hidden');
      bsCalBtn.setAttribute('aria-expanded', 'true');
    });

    root.querySelector('#dc-today-ad').addEventListener('click', () => {
      adTextEl.value = todayAdStr;
      prevAdVal = todayAdStr;
      adPickEl.value = todayAdStr;
      updateGhostMask(adTextEl, adGhostEl, 'AD');
      renderResult(true);
    });
    root.querySelector('#dc-today-bs').addEventListener('click', () => {
      closeDiffPopovers();
      setBsValue(todayBsStr);
    });
    root.querySelector('#dc-convert-btn').addEventListener('click', () => {
      closeDiffPopovers();
      renderResult(true);
    });

    updateGhostMask(adTextEl, adGhostEl, 'AD');
    updateGhostMask(bsTextEl, bsGhostEl, 'BS');
    updateGhostMask(diffAEl, diffAGhostEl, 'AD');
    updateGhostMask(diffBEl, diffBGhostEl, 'AD');
    renderSyncedCalendars(todayAd, todayBs);
  }

  /* ========================================================================
     2. FINANCIAL CALCULATOR (EMI, SIP & RD — ditto financial_calc.html)
     ======================================================================== */

  function mountFinancialCalc(root) {
    let currentTab = 'emi';
    let chartInstance = null;
    let emiTarget = 'emi';
    let dlMode = 'standard';
    let maxPrincipal = 10000000;
    try { maxPrincipal = parseInt(localStorage.getItem('fcpro_fin_maxp'), 10) || 10000000; } catch (_) {}

    const emiExact = { P: 100000, A: 0, n_months: 24, R_annual: 10, isRateYearly: true };

    root.innerHTML = `
      <div class="fin-top-bar">
        <div class="fin-nav-pills" id="fin-nav-pills">
          <button type="button" class="fin-nav-item active" data-ftab="emi">EMI Calculator</button>
          <button type="button" class="fin-nav-item" data-ftab="rd">SIP / RD Calculator</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="fin-range-btn">Max Range</button>
      </div>

      <div class="fin-grid">
        <div class="ws-main-card">
          <div id="fin-emi-section">
            <div class="fin-target-bar">
              <span class="fin-target-label">Calculate:</span>
              <div class="fin-radio-group">
                <label class="fin-radio"><input type="radio" name="finEmiTarget" value="emi" checked> EMI</label>
                <label class="fin-radio"><input type="radio" name="finEmiTarget" value="principal"> Principal</label>
                <label class="fin-radio"><input type="radio" name="finEmiTarget" value="rate"> Rate %</label>
                <label class="fin-radio"><input type="radio" name="finEmiTarget" value="time"> Tenure</label>
              </div>
            </div>

            <div class="field">
              <label class="field-label" for="fin-emi-p"><span>Principal Amount</span><span class="range-value" id="fin-emi-p-val">100,000</span></label>
              <input type="number" id="fin-emi-p" class="input" value="100000" step="1">
              <input type="range" id="fin-emi-p-range" class="range" min="1000" max="${maxPrincipal}" step="1000" value="100000" aria-label="Principal Amount slider" style="margin-top:6px;">
            </div>

            <div class="field">
              <label class="field-label" for="fin-emi-r"><span>Interest Rate</span><span class="range-value" id="fin-emi-r-val">10.00%</span></label>
              <div style="display:flex;gap:8px;">
                <input type="number" id="fin-emi-r" class="input" value="10" step="any">
                <select id="fin-emi-r-unit" class="select" aria-label="Interest Rate unit" style="max-width:120px;">
                  <option value="yearly">Yearly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <input type="range" id="fin-emi-r-range" class="range" min="0.1" max="30" step="0.1" value="10" aria-label="Interest Rate slider" style="margin-top:6px;">
            </div>

            <div class="field">
              <label class="field-label" for="fin-emi-t"><span>Time Period</span><span class="range-value" id="fin-emi-t-val">24 Months</span></label>
              <div style="display:flex;gap:8px;align-items:center;">
                <input type="number" id="fin-emi-t" class="input" value="24" step="1">
                <span class="fmt-chip" style="padding:9px 12px;font-size:0.8rem;">Months</span>
              </div>
              <input type="range" id="fin-emi-t-range" class="range" min="1" max="360" step="1" value="24" aria-label="Time Period slider" style="margin-top:6px;">
            </div>

            <div class="field">
              <label class="field-label" for="fin-emi-a">EMI / Amount</label>
              <input type="number" id="fin-emi-a" class="input" value="0.00" step="0.01" readonly style="font-family:var(--font-mono);font-weight:700;">
              <div id="fin-emi-msg" class="hidden" role="alert" style="margin-top:8px;padding:9px 12px;border-radius:8px;background:var(--danger-bg);color:var(--danger);font-size:0.82rem;font-weight:600;"></div>
            </div>

            <button type="button" class="btn btn-primary btn-lg btn-block" id="fin-dl-open">Download Breakdown PDF</button>
          </div>

          <div id="fin-rd-section" class="hidden">
            <div class="field">
              <label class="field-label" for="fin-rd-freq">Deposit Frequency</label>
              <select id="fin-rd-freq" class="select">
                <option value="1" selected>Monthly</option>
                <option value="3">Quarterly</option>
                <option value="6">Semi-Annually</option>
                <option value="12">Yearly</option>
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="fin-rd-p"><span id="fin-rd-deposit-label">Monthly Deposit</span><span class="range-value" id="fin-rd-p-val">5,000</span></label>
              <input type="number" id="fin-rd-p" class="input" value="5000" step="1">
              <input type="range" id="fin-rd-p-range" class="range" min="500" max="500000" step="500" value="5000" aria-label="Deposit amount slider" style="margin-top:6px;">
            </div>

            <div class="field">
              <label class="field-label" for="fin-rd-r">Return Rate (Annual %)</label>
              <div style="display:flex;gap:8px;">
                <input type="number" id="fin-rd-r" class="input" value="8" step="any">
                <select id="fin-rd-comp" class="select" aria-label="Compounding frequency" style="max-width:155px;">
                  <option value="1">Monthly Comp.</option>
                  <option value="3">Quarterly Comp.</option>
                  <option value="12">Yearly Comp.</option>
                </select>
              </div>
            </div>

            <div class="field">
              <label class="field-label" for="fin-rd-t">Time Period (Months)</label>
              <div style="display:flex;gap:8px;align-items:center;">
                <input type="number" id="fin-rd-t" class="input" value="60" step="1">
                <span class="fmt-chip" style="padding:9px 12px;font-size:0.8rem;">Months</span>
              </div>
            </div>
          </div>
        </div>

        <div class="ws-panel-card" style="position:sticky;top:calc(var(--header-height) + 16px);">
          <div class="fin-summary">
            <div class="fin-summary-label">Total Payable / Maturity</div>
            <div id="fin-total-val" class="fin-total-val">NPR 0.00</div>
            <div id="fin-interest-text" class="fin-interest-val">Total Interest: NPR 0.00</div>
          </div>
          <div style="position:relative;height:220px;width:100%;margin:14px 0;"><canvas id="fin-chart"></canvas></div>
          <div class="size-meter" style="margin-bottom:0;">
            <div class="size-meter-row">
              <span>Principal / Interest</span>
              <strong id="fin-bar-perc" style="font-family:var(--font-mono);font-size:0.8rem;">50% / 50%</strong>
            </div>
            <div class="size-bar-track" style="display:flex;height:10px;">
              <div id="fin-bar-p" style="width:50%;background:linear-gradient(90deg,#2563eb,#0ea5e9);transition:width 420ms var(--ease-spring);"></div>
              <div id="fin-bar-i" style="width:50%;background:linear-gradient(90deg,#059669,#14b8a6);transition:width 420ms var(--ease-spring);"></div>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;font-size:0.76rem;color:var(--text-tertiary);">
              <span>● Principal</span>
              <span>● Interest</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Max Range Modal -->
      <div id="fin-range-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="fin-range-title">
        <div class="modal-box" style="max-width:420px;">
          <header class="modal-header">
            <h3 id="fin-range-title" style="font-size:1rem;font-weight:700;">Slider Range</h3>
            <button type="button" class="btn btn-secondary btn-xs" id="fin-range-close" aria-label="Close">✕</button>
          </header>
          <div class="modal-body">
            <div class="field">
              <label class="field-label" for="fin-set-max-p">Max Principal Range (NPR)</label>
              <input type="number" id="fin-set-max-p" class="input" value="${maxPrincipal}">
            </div>
            <button type="button" class="btn btn-primary btn-block" id="fin-range-save">Save</button>
          </div>
        </div>
      </div>

      <!-- PDF Export Modal -->
      <div id="fin-dl-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="fin-dl-title">
        <div class="modal-box" style="max-width:440px;">
          <header class="modal-header">
            <h3 id="fin-dl-title" style="font-size:1rem;font-weight:700;">Export EMI Breakdown PDF</h3>
            <button type="button" class="btn btn-secondary btn-xs" id="fin-dl-close" aria-label="Close">✕</button>
          </header>
          <div class="modal-body">
            <div class="seg-group" style="margin-bottom:14px;">
              <button type="button" class="seg-btn active" id="fin-btn-std">Standard</button>
              <button type="button" class="seg-btn" id="fin-btn-cst">Custom Format</button>
            </div>
            <div id="fin-cst-fields" class="hidden">
              <div class="field"><label class="field-label" for="fin-dl-name">Generated by</label><input type="text" id="fin-dl-name" class="input" placeholder="RK"></div>
              <div class="field"><label class="field-label" for="fin-dl-date">Date</label><input type="date" id="fin-dl-date" class="input"></div>
            </div>
            <button type="button" class="btn btn-primary btn-lg btn-block" id="fin-dl-exec">Export Now</button>
          </div>
        </div>
      </div>
    `;

    const q = (sel) => root.querySelector(sel);
    const fmtNPR = (val) => isNaN(val) ? '—' : val.toLocaleString('en-US', { style: 'currency', currency: 'NPR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

    function initChart() {
      if (!global.Chart) return;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      chartInstance = new global.Chart(q('#fin-chart').getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: ['Principal', 'Interest'],
          datasets: [{
            data: [100, 10],
            backgroundColor: ['#2563eb', '#059669'],
            borderWidth: 3,
            borderColor: isDark ? '#11192e' : '#ffffff',
            borderRadius: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '68%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { padding: 16, usePointStyle: true, pointStyleWidth: 10, color: isDark ? '#cbd5e1' : '#64748b', font: { family: "'Inter', sans-serif", size: 12, weight: '500' } }
            }
          }
        }
      });
    }

    function updateChart(p, i) {
      if (!chartInstance) return;
      if (isNaN(p) || p <= 0) {
        chartInstance.data.datasets[0].data = [0, 0];
        chartInstance.update();
        q('#fin-bar-p').style.width = '0%';
        q('#fin-bar-i').style.width = '0%';
        q('#fin-bar-perc').textContent = '0% / 0%';
        return;
      }
      const chartI = i < 0 ? 0 : i;
      chartInstance.data.datasets[0].data = [p, chartI];
      chartInstance.update();
      const total = p + chartI;
      const pPerc = (p / total) * 100;
      const iPerc = (chartI / total) * 100;
      q('#fin-bar-p').style.width = `${pPerc}%`;
      q('#fin-bar-i').style.width = `${iPerc}%`;
      q('#fin-bar-perc').textContent = `${pPerc.toFixed(1)}% / ${iPerc.toFixed(1)}%`;
    }

    function syncEditableFieldsToModel() {
      const roMap = { emi: 'fin-emi-a', principal: 'fin-emi-p', rate: 'fin-emi-r', time: 'fin-emi-t' };
      const ro = roMap[emiTarget];
      if (ro !== 'fin-emi-p') emiExact.P = parseInt(q('#fin-emi-p').value, 10) || 0;
      if (ro !== 'fin-emi-r') {
        emiExact.R_annual = parseFloat(q('#fin-emi-r').value) || 0;
        emiExact.isRateYearly = q('#fin-emi-r-unit').value === 'yearly';
      }
      if (ro !== 'fin-emi-t') emiExact.n_months = parseFloat(q('#fin-emi-t').value) || 0;
      if (ro !== 'fin-emi-a') emiExact.A = parseFloat(q('#fin-emi-a').value) || 0;
    }

    function syncModelToInputs() {
      if (document.activeElement?.id !== 'fin-emi-p') q('#fin-emi-p').value = Math.round(emiExact.P);
      q('#fin-emi-p-val').textContent = Math.round(emiExact.P).toLocaleString('en-US');
      q('#fin-emi-p-range').value = Math.round(emiExact.P);

      if (document.activeElement?.id !== 'fin-emi-r') q('#fin-emi-r').value = emiExact.R_annual.toFixed(2);
      q('#fin-emi-r-val').textContent = `${emiExact.R_annual.toFixed(2)}%`;
      q('#fin-emi-r-unit').value = emiExact.isRateYearly ? 'yearly' : 'monthly';
      q('#fin-emi-r-range').value = emiExact.R_annual;

      const isFracTenure = isFinite(emiExact.n_months) && Math.abs(emiExact.n_months - Math.round(emiExact.n_months)) > 0.01;
      const dispM = isFinite(emiExact.n_months) ? (isFracTenure ? Number(emiExact.n_months.toFixed(2)) : Math.round(emiExact.n_months)) : 0;
      if (document.activeElement?.id !== 'fin-emi-t') q('#fin-emi-t').value = dispM;
      q('#fin-emi-t-val').textContent = isFracTenure ? `${emiExact.n_months.toFixed(1)} Months` : `${Math.round(dispM)} Months`;
      q('#fin-emi-t-range').value = Math.round(dispM);

      if (document.activeElement?.id !== 'fin-emi-a') q('#fin-emi-a').value = emiExact.A.toFixed(2);
    }

    function simulateAmortizationTotal(P, A, rMonthly, maxMonths = 1200) {
      let balance = P;
      let totalPaid = 0;
      let fullMonths = 0;
      let finalPayment = 0;
      while (balance > 0.005 && fullMonths < maxMonths) {
        const interest = balance * rMonthly;
        const due = balance + interest;
        if (due <= A + 0.005) {
          finalPayment = due;
          totalPaid += due;
          balance = 0;
          break;
        }
        balance = due - A;
        totalPaid += A;
        fullMonths++;
      }
      return { totalPaid, interest: Math.max(0, totalPaid - P), fullMonths, finalPayment };
    }

    function showEmiError(text) {
      const msgBox = q('#fin-emi-msg');
      msgBox.textContent = text;
      msgBox.classList.remove('hidden');
      syncModelToInputs();
      q('#fin-total-val').textContent = '—';
      q('#fin-interest-text').textContent = '—';
      updateChart(0, 0);
    }

    function computeEmiFromModel() {
      const msgBox = q('#fin-emi-msg');
      msgBox.classList.add('hidden');
      let { P, A, n_months: n, R_annual, isRateYearly: isYearly } = emiExact;
      let r_monthly = isYearly ? (R_annual / 12 / 100) : (R_annual / 100);
      let totalPaid = 0, interest = 0;

      if (emiTarget === 'emi') {
        if (P > 0 && n > 0 && r_monthly >= 0) {
          A = r_monthly === 0 ? (P / n) : (P * r_monthly * Math.pow(1 + r_monthly, n) / (Math.pow(1 + r_monthly, n) - 1));
          emiExact.A = A;
        } else {
          emiExact.A = 0;
          syncModelToInputs();
          q('#fin-total-val').textContent = '—';
          q('#fin-interest-text').textContent = 'Total Interest: —';
          updateChart(0, 0);
          return;
        }
        totalPaid = emiExact.A * emiExact.n_months;
        interest = Math.max(0, totalPaid - emiExact.P);
      } else if (emiTarget === 'principal') {
        if (A > 0 && n > 0) {
          P = r_monthly === 0 ? A * n : Math.round(A * ((Math.pow(1 + r_monthly, n) - 1) / (r_monthly * Math.pow(1 + r_monthly, n))));
          emiExact.P = P;
        } else {
          emiExact.P = 0;
          syncModelToInputs();
          q('#fin-total-val').textContent = '—';
          q('#fin-interest-text').textContent = 'Total Interest: —';
          updateChart(0, 0);
          return;
        }
        totalPaid = emiExact.A * emiExact.n_months;
        interest = Math.max(0, totalPaid - emiExact.P);
      } else if (emiTarget === 'time') {
        if (!(P > 0 && A > 0)) {
          emiExact.n_months = 0;
          syncModelToInputs();
          q('#fin-total-val').textContent = '—';
          q('#fin-interest-text').textContent = 'Total Interest: —';
          updateChart(0, 0);
          return;
        }
        if (r_monthly === 0) {
          emiExact.n_months = P / A;
          totalPaid = P;
          interest = 0;
        } else {
          const minEMI = P * r_monthly;
          if (A <= minEMI) {
            emiExact.n_months = Infinity;
            showEmiError(`EMI must be > Rs. ${minEMI.toFixed(2)} to repay the loan.`);
            return;
          }
          // Exact unrounded tenure + exact amortization counting the smaller final payment!
          emiExact.n_months = Math.log(A / (A - minEMI)) / Math.log(1 + r_monthly);
          const sim = simulateAmortizationTotal(P, A, r_monthly);
          totalPaid = sim.totalPaid;
          interest = sim.interest;
        }
      } else if (emiTarget === 'rate') {
        if (!(P > 0 && A > 0 && n > 0)) {
          emiExact.R_annual = 0;
          syncModelToInputs();
          q('#fin-total-val').textContent = '—';
          q('#fin-interest-text').textContent = 'Total Interest: —';
          updateChart(0, 0);
          return;
        }
        if (A * n <= P) {
          emiExact.R_annual = 0;
          const minNeeded = (P / n).toFixed(2);
          showEmiError(`EMI is too low — must be > Rs. ${minNeeded} for ${Math.round(n)} months to cover Principal.`);
          return;
        }
        let lo = 1e-6, hi = 1;
        const f = r => P * r - A * (1 - Math.pow(1 + r, -n));
        let flo = f(lo), fhi = f(hi);
        if (flo * fhi > 0) { hi = 5; fhi = f(hi); }
        if (flo * fhi > 0) {
          emiExact.R_annual = 0;
          showEmiError('Cannot find exact rate for these inputs.');
          return;
        }
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2;
          const fmid = f(mid);
          if (Math.abs(fmid) < 1e-10 || (hi - lo) < 1e-12) { r_monthly = mid; break; }
          if (fmid * flo < 0) { hi = mid; fhi = fmid; } else { lo = mid; flo = fmid; }
        }
        r_monthly = (lo + hi) / 2;
        emiExact.R_annual = isYearly ? r_monthly * 12 * 100 : r_monthly * 100;
        totalPaid = emiExact.A * emiExact.n_months;
        interest = Math.max(0, totalPaid - emiExact.P);
      }

      syncModelToInputs();
      q('#fin-total-val').textContent = fmtNPR(totalPaid);
      q('#fin-interest-text').textContent = `Total Interest: ${fmtNPR(interest)}`;
      updateChart(emiExact.P, interest);
    }

    function calcRD() {
      const P = parseInt(q('#fin-rd-p').value, 10) || 0;
      const r = parseFloat(q('#fin-rd-r').value) || 0;
      const totalMonths = parseInt(q('#fin-rd-t').value, 10) || 0;
      const compFreq = parseFloat(q('#fin-rd-comp').value);
      const depFreq = parseFloat(q('#fin-rd-freq').value);
      q('#fin-rd-p-val').textContent = P.toLocaleString('en-US');

      if (P <= 0 || totalMonths <= 0) {
        q('#fin-total-val').textContent = '—';
        q('#fin-interest-text').textContent = 'Total Interest: —';
        updateChart(0, 0);
        return;
      }
      const n = Math.floor(totalMonths / depFreq);
      const r_period = r === 0 ? 0 : (r / 100) / (12 / compFreq);
      let maturity = 0, invested = 0;
      for (let i = 0; i < n; i++) {
        const monthsRemaining = totalMonths - i * depFreq;
        if (r_period === 0) maturity += P;
        else {
          const compounds = Math.floor(monthsRemaining / compFreq);
          const fractional = (monthsRemaining % compFreq) / compFreq;
          let amount = P * Math.pow(1 + r_period, compounds);
          if (fractional > 0) amount *= (1 + r_period * fractional);
          maturity += amount;
        }
        invested += P;
      }
      updateChart(invested, maturity - invested);
      q('#fin-total-val').textContent = fmtNPR(maturity);
      q('#fin-interest-text').textContent = `Total Interest: ${fmtNPR(maturity - invested)}`;
    }

    function generateBreakdownPDF(genName, dlDate) {
      if (!global.jspdf?.jsPDF) return showToast('PDF library still loading.', 'warning');
      const { P, A, n_months: n_exact, R_annual, isRateYearly: isYearly } = emiExact;
      const { jsPDF } = global.jspdf;
      const doc = new jsPDF();
      const r_monthly = isYearly ? R_annual / 12 / 100 : R_annual / 100;

      doc.setTextColor(30, 41, 59); doc.setFontSize(22); doc.setFont('helvetica', 'bold');
      doc.text('EMI Breakdown Report', 14, 22);
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
      doc.text(`Generated by: ${genName}`, 14, 30);
      doc.text(`Date: ${dlDate}`, 14, 36);
      doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.5); doc.line(14, 40, 196, 40);

      const tenureLbl = Math.abs(n_exact - Math.round(n_exact)) > 0.01 ? `${n_exact.toFixed(1)} mo` : `${Math.round(n_exact)} months`;
      doc.setTextColor(15, 23, 42); doc.setFontSize(11); doc.setFont('helvetica', 'bold');
      doc.text(`Principal: Rs. ${P.toLocaleString()}`, 14, 48);
      doc.text(`Rate: ${R_annual.toFixed(2)}% (${isYearly ? 'Yearly' : 'Monthly'})`, 70, 48);
      doc.text(`EMI: Rs. ${A.toFixed(2)}`, 130, 48);
      doc.text(`Tenure: ${tenureLbl}`, 170, 48);

      const bodyData = [];
      let balance = P;
      let m = 0;
      const maxM = Math.min(1200, Math.ceil(n_exact) + 1);
      while (balance > 0.005 && m < maxM) {
        m++;
        const interest = balance * r_monthly;
        const due = balance + interest;
        if (due <= A + 0.005 || m === Math.ceil(n_exact) && balance - (A - interest) < 0.05) {
          bodyData.push([m, due.toFixed(2), balance.toFixed(2), interest.toFixed(2), '0.00']);
          balance = 0;
          break;
        }
        const principalPart = A - interest;
        balance = Math.max(0, balance - principalPart);
        bodyData.push([m, A.toFixed(2), principalPart.toFixed(2), interest.toFixed(2), balance.toFixed(2)]);
      }

      doc.autoTable({
        startY: 56,
        head: [['Month', 'EMI Amount', 'Principal Paid', 'Interest Paid', 'Remaining Balance']],
        body: bodyData,
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 9, cellPadding: 4, lineColor: [226, 232, 240], lineWidth: 0.1 },
        headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold', halign: 'center' },
        bodyStyles: { textColor: [30, 41, 59] },
        columnStyles: { 0: { halign: 'center', fontStyle: 'bold' }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        didDrawPage: (data) => {
          doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(148, 163, 184);
          doc.text('Generated by Toolkit Pro', data.settings.margin.left, doc.internal.pageSize.height - 10);
          doc.text(`Page ${doc.internal.getNumberOfPages()}`, doc.internal.pageSize.width - data.settings.margin.right - 15, doc.internal.pageSize.height - 10);
        }
      });

      doc.save('FinCalc-EMI-Breakdown.pdf');
      showToast('Breakdown PDF downloaded!', 'success');
    }

    // Event bindings
    root.querySelectorAll('[data-ftab]').forEach(btn => btn.addEventListener('click', () => {
      currentTab = btn.dataset.ftab;
      root.querySelectorAll('[data-ftab]').forEach(b => b.classList.toggle('active', b === btn));
      q('#fin-nav-pills').classList.toggle('rd-active', currentTab === 'rd');
      q('#fin-emi-section').classList.toggle('hidden', currentTab !== 'emi');
      q('#fin-rd-section').classList.toggle('hidden', currentTab !== 'rd');
      if (currentTab === 'emi') { syncModelToInputs(); computeEmiFromModel(); }
      else calcRD();
    }));

    root.querySelectorAll('input[name="finEmiTarget"]').forEach(r => r.addEventListener('change', () => {
      emiTarget = r.value;
      syncEditableFieldsToModel();
      ['fin-emi-p', 'fin-emi-r', 'fin-emi-t', 'fin-emi-a'].forEach(id => { q(`#${id}`).readOnly = false; });
      const roId = { emi: 'fin-emi-a', principal: 'fin-emi-p', rate: 'fin-emi-r', time: 'fin-emi-t' }[emiTarget];
      q(`#${roId}`).readOnly = true;
      computeEmiFromModel();
    }));

    const onEmiInput = () => { syncEditableFieldsToModel(); computeEmiFromModel(); };
    q('#fin-emi-p').addEventListener('input', () => { q('#fin-emi-p-range').value = q('#fin-emi-p').value; onEmiInput(); });
    q('#fin-emi-p-range').addEventListener('input', () => { q('#fin-emi-p').value = q('#fin-emi-p-range').value; onEmiInput(); });
    q('#fin-emi-r').addEventListener('input', () => { q('#fin-emi-r-range').value = q('#fin-emi-r').value; onEmiInput(); });
    q('#fin-emi-r-range').addEventListener('input', () => { q('#fin-emi-r').value = q('#fin-emi-r-range').value; onEmiInput(); });
    q('#fin-emi-r-unit').addEventListener('change', onEmiInput);
    q('#fin-emi-t').addEventListener('input', () => { q('#fin-emi-t-range').value = q('#fin-emi-t').value; onEmiInput(); });
    q('#fin-emi-t-range').addEventListener('input', () => { q('#fin-emi-t').value = q('#fin-emi-t-range').value; onEmiInput(); });
    q('#fin-emi-a').addEventListener('input', onEmiInput);

    q('#fin-rd-freq').addEventListener('change', () => {
      const lbl = { '1': 'Monthly Deposit', '3': 'Quarterly Deposit', '6': 'Semi-Annual Deposit', '12': 'Yearly Deposit' }[q('#fin-rd-freq').value];
      q('#fin-rd-deposit-label').textContent = lbl || 'Monthly Deposit';
      calcRD();
    });
    q('#fin-rd-p').addEventListener('input', () => { q('#fin-rd-p-range').value = q('#fin-rd-p').value; calcRD(); });
    q('#fin-rd-p-range').addEventListener('input', () => { q('#fin-rd-p').value = q('#fin-rd-p-range').value; calcRD(); });
    q('#fin-rd-r').addEventListener('input', calcRD);
    q('#fin-rd-comp').addEventListener('change', calcRD);
    q('#fin-rd-t').addEventListener('input', calcRD);

    // Range Settings Modal
    q('#fin-range-btn').addEventListener('click', () => { q('#fin-range-modal').classList.remove('hidden'); q('#fin-set-max-p')?.focus(); });
    q('#fin-range-close').addEventListener('click', () => q('#fin-range-modal').classList.add('hidden'));
    q('#fin-range-save').addEventListener('click', () => {
      maxPrincipal = Math.max(10000, parseInt(q('#fin-set-max-p').value, 10) || 10000000);
      try { localStorage.setItem('fcpro_fin_maxp', String(maxPrincipal)); } catch (_) {}
      q('#fin-emi-p-range').max = maxPrincipal;
      q('#fin-rd-p-range').max = maxPrincipal;
      q('#fin-range-modal').classList.add('hidden');
      showToast('Slider range updated', 'success', 2000);
    });

    // PDF Export Modal (uses local date so 00:00-05:45 NPT shows today, not yesterday!)
    q('#fin-dl-open').addEventListener('click', () => {
      if (!(emiExact.P > 0 && emiExact.A > 0 && isFinite(emiExact.n_months) && emiExact.n_months > 0)) return showToast('Compute a valid EMI first.', 'warning');
      q('#fin-dl-modal').classList.remove('hidden');
      q('#fin-dl-date').value = FCPro.utils.localDateISO ? FCPro.utils.localDateISO() : new Date().toISOString().slice(0, 10);
    });
    q('#fin-dl-close').addEventListener('click', () => q('#fin-dl-modal').classList.add('hidden'));
    q('#fin-btn-std').addEventListener('click', () => { dlMode = 'standard'; q('#fin-btn-std').classList.add('active'); q('#fin-btn-cst').classList.remove('active'); q('#fin-cst-fields').classList.add('hidden'); });
    q('#fin-btn-cst').addEventListener('click', () => { dlMode = 'custom'; q('#fin-btn-cst').classList.add('active'); q('#fin-btn-std').classList.remove('active'); q('#fin-cst-fields').classList.remove('hidden'); });
    q('#fin-dl-exec').addEventListener('click', () => {
      let genName = 'Toolkit Pro';
      let dlDate = new Date().toLocaleDateString();
      if (dlMode === 'custom') {
        const n = q('#fin-dl-name').value.trim();
        const d = q('#fin-dl-date').value;
        if (n) genName = n;
        if (d) {
          const [yy, mm, dd] = d.split('-').map(Number);
          dlDate = new Date(yy, (mm || 1) - 1, dd || 1).toLocaleDateString();
        }
      }
      generateBreakdownPDF(genName, dlDate);
      q('#fin-dl-modal').classList.add('hidden');
    });

    // Keep chart theme synced if user toggles dark mode inside Settings
    const themeObs = new MutationObserver(() => {
      if (!chartInstance) return;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      chartInstance.options.plugins.legend.labels.color = isDark ? '#cbd5e1' : '#64748b';
      chartInstance.data.datasets[0].borderColor = isDark ? '#11192e' : '#ffffff';
      chartInstance.update();
    });
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    initChart();
    computeEmiFromModel();

    return () => {
      themeObs.disconnect();
      chartInstance?.destroy?.();
    };
  }

  FCPro.dates = { adToBs, bsToAd, parseYMD, BS_MONTH_DAYS };

  FCPro.utilityTools = {
    'date-converter': (r, c) => mountDateConverter(r, c),
    'financial-calc': (r, c) => mountFinancialCalc(r, c)
  };
})(window);
