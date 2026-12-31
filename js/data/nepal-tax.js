/* ==========================================================================
   Toolkit Pro — Nepal tax rates. Update this one file each fiscal year.
   Amounts are in rupees. Slab widths apply to yearly taxable income.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});

  FCPro.nepalTax = {
    year: '2083/84',

    slabs: [
      { width: 1000000, rate: 1 },
      { width: 500000, rate: 10 },
      { width: 1000000, rate: 20 },
      { width: 1500000, rate: 27 },
      { width: Infinity, rate: 29 }
    ],

    // Share of basic salary, in percent
    funds: {
      none: { label: 'None', employee: 0, employer: 0 },
      ssf: { label: 'SSF', employee: 11, employer: 20, firstSlabFree: true },
      pf: { label: 'PF', employee: 10, employer: 10 }
    },

    retirementCap: 500000,   // and never more than one third of income
    insuranceCaps: { life: 40000, health: 20000, house: 10000 },
    remoteAreas: { none: 0, A: 50000, B: 40000, C: 30000, D: 20000, E: 10000 },
    femaleRebate: 10,        // percent of tax, when salary is the only income

    vat: 13
  };
})(typeof window !== 'undefined' ? window : globalThis);
