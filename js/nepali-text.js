/* ==========================================================================
   Toolkit Pro — Nepali text engine (no DOM)
   Preeti <-> Unicode, mixed-English detection, Romanized suggestions.
   The mapping table below was written for this project from the Preeti layout.
   ========================================================================== */

(function (global) {
  'use strict';

  const FCPro = (global.FCPro = global.FCPro || {});

  /* Private marks for glyphs whose place on paper differs from their place in Unicode */
  const REPH = '\uE000';   // र् drawn above, typed after its syllable
  const LEFT_I = '\uE001'; // ि drawn (and typed) before its syllable
  const TAIL = '\uE002';   // the hook that turns प into फ, भ into झ, उ into ऊ

  const ZWJ = '\u200D';
  const CONS = '[\u0915-\u0939]\u093C?';
  const CLUSTER = `(?:${CONS}\u094D${ZWJ}?)*${CONS}(?:\u094D${CONS})*`;
  const MATRA = '[\u093E-\u094C]';
  const SIGN = '[\u0901-\u0903]';

  /* Preeti key -> Unicode */
  const PREETI = {
    a: 'ब', b: 'द', c: 'अ', d: 'म', e: 'भ', f: 'ा', g: 'न', h: 'ज', i: 'ष्', j: 'व', k: 'प', l: LEFT_I, m: TAIL,
    n: 'ल', o: 'य', p: 'उ', q: 'त्र', r: 'च', s: 'क', t: 'त', u: 'ग', v: 'ख', w: 'ध', x: 'ह', y: 'थ', z: 'श',
    A: 'ब्', B: 'द्य', C: 'ऋ', D: 'म्', E: 'भ्', F: 'ँ', G: 'न्', H: 'ज्', I: 'क्ष्', J: 'व्', K: 'प्', L: 'ी', M: 'ः',
    N: 'ल्', O: 'इ', P: 'ए', Q: 'त्त', R: 'च्', S: 'क्', T: 'त्', U: 'ग्', V: 'ख्', W: 'ध्', X: 'ह्', Y: 'थ्', Z: 'श्',
    0: 'ण्', 1: 'ज्ञ', 2: 'द्द', 3: 'घ', 4: 'द्ध', 5: 'छ', 6: 'ट', 7: 'ठ', 8: 'ड', 9: 'ढ',
    ')': '०', '!': '१', '@': '२', '#': '३', $: '४', '%': '५', '^': '६', '&': '७', '*': '८', '(': '९',
    '`': 'ञ', '~': 'ञ्', '[': 'ृ', ']': 'े', '{': REPH, '}': 'ै', '\\': '्', '|': '्र', ';': 'स', ':': 'स्',
    "'": 'ु', '"': 'ू', '+': 'ं', '/': 'र', '>': 'श्र', '?': 'रु',
    ',': ',', '.': '।', '<': '?', '-': '(', _: ')', '=': '.',
    '¿': 'रू', '¥': `र्${ZWJ}`, '«': '्र', Ø: '्य', '¡': 'ज्ञ्', '¢': 'द्घ', '£': 'घ्', '‰': 'झ्', '´': 'झ', ˆ: 'फ्',
    ª: 'ङ', '§': 'ट्ट', Ý: 'ट्ठ', '¶': 'ठ्ठ', '•': 'ड्ड', '°': 'ड्ढ', '›': 'द्र', '„': 'ध्र', å: 'द्व', ß: 'द्म', Å: 'हृ',
    Ì: 'न्न', Í: 'ङ्क', Î: 'ङ्ख', Ë: 'ङ्ग', '‹': 'ङ्घ', '˜': 'ऽ', ç: 'ॐ', '‘': 'ॅ',
    '±': '+', '×': '×', '÷': '/', Ö: '=', Ü: '%', Û: '!', Ù: ';', '–': '-', '—': '—', '¬': '…', '…': '‘', Ú: '’', Æ: '”', æ: '“',
    // Whole letters built from several keys
    'k|m': 'फ्र', km: 'फ', em: 'झ', pm: 'ऊ', qm: 'क्र', Qm: 'क्त', 'if': 'ष', If: 'क्ष', '0f': 'ण',
    cf: 'आ', 'cf]': 'ओ', 'cf}': 'औ', 'P]': 'ऐ', 'O{': 'ई'
  };

  /* Unicode -> Preeti where the table above does not give the usual way to type it */
  const REVERSE_FIX = {
    'ष': 'if', 'क्ष': 'If', 'ण': '0f', 'झ': 'em', 'फ': 'km', 'ऊ': 'pm', '्र': '|', '।': '.', '॥': '..',
    'ो': 'f]', 'ौ': 'f}', 'ॉ': 'f‘', 'ऑ': 'cf‘', 'ि': 'l', '"': 'Æ', '”': 'Æ', '“': 'æ', '’': 'Ú', "'": 'Ú', '‘': '…',
    '−': '–', '*': '×'
  };

  function buildTrie(entries) {
    const root = new Map();
    for (const [from, to] of entries) {
      let node = root;
      for (const ch of from) {
        if (!node.has(ch)) node.set(ch, new Map());
        node = node.get(ch);
      }
      node.value = to;
    }
    return root;
  }

  /* Longest match at every position. Linear, because no key is longer than a few characters. */
  function translate(str, trie, miss) {
    let out = '';
    for (let i = 0; i < str.length;) {
      let node = trie, best = null, end = i;
      for (let j = i; j < str.length && (node = node.get(str[j])); j++) {
        if (node.value !== undefined) { best = node.value; end = j + 1; }
      }
      if (best === null) { out += miss(str[i]); i++; } else { out += best; i = end; }
    }
    return out;
  }

  const TO_UNICODE = buildTrie(Object.entries(PREETI));
  const reverse = new Map();
  for (const [key, val] of Object.entries(PREETI)) {
    if (/[\uE000-\uE002]/.test(val)) continue;
    const had = reverse.get(val);
    if (had === undefined || key.length < had.length) reverse.set(val, key);
  }
  Object.entries(REVERSE_FIX).forEach(([k, v]) => reverse.set(k, v));
  const TO_PREETI = buildTrie(reverse);

  const re = (src) => new RegExp(src, 'g');
  const RULES = [
    // Hook typed after a vowel sign: k]m = फे
    [re(`प(्र)?(${MATRA}*)${TAIL}`), (_, r, m) => `फ${r || ''}${m}`],
    [re(`भ(${MATRA}*)${TAIL}`), 'झ$1'], [re(`उ(${MATRA}*)${TAIL}`), 'ऊ$1'],
    [re(`त्र(${MATRA}*)${TAIL}`), 'क्र$1'], [re(`त्त(${MATRA}*)${TAIL}`), 'क्त$1'], [re(TAIL), ''],
    // A half letter plus the upright bar is the full letter
    [/([\u0915-\u0939])\u094Dा/g, '$1'],
    // ि moves behind its whole consonant cluster
    [re(`${LEFT_I}(${CLUSTER})`), '$1ि'], [re(LEFT_I), 'ि'],
    // Reph moves in front of its cluster, past any signs typed before it
    [re(`इ${REPH}`), 'ई'],
    [re(`(${CLUSTER})(${MATRA}*${SIGN}*)${REPH}`), 'र्$1$2'], [re(REPH), 'र्'],
    // Vowel signs typed after ं or ँ
    [re(`(${SIGN})(${MATRA}+)`), '$2$1'],
    // Split vowels
    [/अा/g, 'आ'], [/ाे|ेा/g, 'ो'], [/ाै|ैा/g, 'ौ'], [/ाॅ|ॅा/g, 'ॉ'],
    [/आे|अो/g, 'ओ'], [/आै|अौ/g, 'औ'], [/आॅ|अॉ/g, 'ऑ'], [/एे/g, 'ऐ'], [/उु/g, 'ऊ'],
    [/([\u093E-\u094C\u0901-\u0903])\1+/g, '$1']
  ];

  function preetiWordToUnicode(word) {
    let s = translate(word, TO_UNICODE, ch => ch);
    for (const [from, to] of RULES) s = s.replace(from, to);
    return s.normalize('NFC');
  }

  /* ---- Mixed English in plain text ---------------------------------------
     A letter-pair table (js/data/nepali-words.js) gives, for each pair, how much
     likelier it is in English than in typed Preeti. The best labelling of the whole
     line is found with Viterbi, so short words follow their neighbours.            */
  const SYMBOLS = 95; // word edge + 94 printable characters
  const symbol = ch => { const c = ch.charCodeAt(0); return c > 32 && c < 127 ? c - 32 : 0; };

  function englishScore(word) {
    const pairs = FCPro.nepaliData?.englishPairs;
    if (!pairs) return 0;
    if (/[^\x20-\x7E]/.test(word)) return -50;
    if (/^(https?:\/\/|www\.)\S+$|^[\w.+-]+@[\w-]+\.[a-z.]+$/i.test(word)) return 50;
    if (/^\d{2,}$/.test(word)) return 50; // 2081 typed as digits; one digit can be a word (5 is छ)
    if (!/[A-Za-z]/.test(word)) return 0; // numbers and marks follow the words around them
    let score = 0, prev = 0;
    for (const ch of `${word} `) {
      const cur = symbol(ch);
      score += pairs[prev * SYMBOLS + cur] / 5;
      prev = cur;
    }
    return score;
  }

  function labelEnglish(words) {
    const SWITCH = 2.5, NEPALI_START = 1;
    let eng = -NEPALI_START, nep = 0;
    const back = [];
    for (const w of words) {
      const s = englishScore(w) / 2;
      const fromEng = eng >= nep - SWITCH, fromNep = nep >= eng - SWITCH;
      back.push([fromEng, fromNep]);
      const e = (fromEng ? eng : nep - SWITCH) + s, n = (fromNep ? nep : eng - SWITCH) - s;
      eng = e; nep = n;
    }
    const out = new Array(words.length);
    let isEng = eng > nep;
    for (let i = words.length - 1; i >= 0; i--) {
      out[i] = isEng;
      isEng = isEng ? back[i][0] : !back[i][1];
    }
    return out;
  }

  function preetiToUnicode(text, { keepEnglish = false } = {}) {
    return String(text || '').split('\n').map(line => {
      const parts = line.split(/(\s+)/);
      const english = keepEnglish ? labelEnglish(parts.filter((_, i) => i % 2 === 0)) : null;
      return parts.map((p, i) => (i % 2 || english?.[i / 2] ? p : preetiWordToUnicode(p))).join('');
    }).join('\n');
  }

  /* ---- Unicode -> Preeti -------------------------------------------------- */
  const SYLLABLE = new RegExp(`(र्(?=[\u0915-\u0939]))?(${CLUSTER})(\u094D?)(${MATRA}*)(${SIGN}*)`, 'g');

  function unicodeToPreeti(text) {
    const src = String(text || '').normalize('NFC').replace(/\u200C/g, '').replace(/([\u0915-\u0939])\u093C/g, '$1');
    const mapped = s => translate(s, TO_PREETI, ch => ch);
    let out = '', last = 0;
    for (const m of src.matchAll(SYLLABLE)) {
      out += mapped(src.slice(last, m.index));
      last = m.index + m[0].length;
      const [, reph, cluster, halant, matras, signs] = m;
      // र्‍य (eyelash form) is its own glyph, unlike reph
      const body = cluster.split(`र्${ZWJ}`).map(part => mapped(part.split(ZWJ).join(''))).join('¥');
      out += (matras.includes('ि') ? 'l' : '') + body + (halant ? '\\' : '') + mapped(matras.replace('ि', '')) + (reph ? '{' : '') + mapped(signs);
    }
    return out + mapped(src.slice(last));
  }

  /* ---- Romanized ----------------------------------------------------------- */
  const LATIN = {
    क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
    त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'w', श: 'sh', ष: 'sh', स: 's', ह: 'h',
    अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
    'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ः': 'h'
  };

  function romanize(word) {
    // People rarely type the nasal mark, so ँ and a final ं are left out
    const w = word.normalize('NFC').replace(/[\u200C\u200D\u093Cँ]|ं$/g, '').replace(/ज्ञ/g, 'ग्य');
    let out = '';
    for (let i = 0; i < w.length; i++) {
      const ch = w[i], next = w[i + 1];
      if (ch === '्') continue;
      out += LATIN[ch] ?? ch;
      if (/[\u0915-\u0939]/.test(ch) && !/[\u093E-\u094D]/.test(next || '')) {
        // The unwritten "a" is silent at the end of a word, except after a joined letter
        const last = i === w.length - 1;
        if (!last || w[i - 1] === '्' || w.length === 1) out += 'a';
      }
    }
    return out;
  }

  /* Spelling-tolerant key: people type "chha/cha/xa", "aa/a", "ee/i", "v/w/b" for the same word */
  function romanKey(roman) {
    return roman.toLowerCase()
      .replace(/x/g, 'chh').replace(/ph|f/g, 'f').replace(/ksh/g, 'ch').replace(/chh|ch/g, 'c')
      .replace(/sh/g, 's').replace(/z/g, 'j').replace(/[vw]/g, 'b').replace(/q/g, 'k')
      .replace(/a+/g, 'a').replace(/ee+|ii+|y(?![aeiou])/g, 'i').replace(/oo+|uu+/g, 'u')
      .replace(/([tdkgbj])h/g, '$1').replace(/([bcdfgjklmnprst])\1+/g, '$1').replace(/ng/g, 'n')
      .replace(/m(?=[bpf])/g, 'n').replace(/(?!^)a(?!i|u)/g, '');
  }

  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  }

  const CONSONANT_RULES = {
    kh: 'ख', gh: 'घ', ng: 'ङ', chh: 'छ', ch: 'च', x: 'छ', jh: 'झ', th: 'थ', dh: 'ध', ph: 'फ', bh: 'भ', sh: 'श', gy: 'ज्ञ', ksh: 'क्ष', tr: 'त्र',
    Th: 'ठ', Dh: 'ढ', T: 'ट', D: 'ड', N: 'ण', Sh: 'ष', k: 'क', g: 'ग', c: 'क', j: 'ज', z: 'ज', t: 'त', d: 'द', n: 'न', p: 'प', f: 'फ', b: 'ब', m: 'म',
    y: 'य', r: 'र', l: 'ल', v: 'व', w: 'व', s: 'स', h: 'ह', q: 'क'
  };
  const VOWEL_RULES = {
    aa: ['आ', 'ा'], ai: ['ऐ', 'ै'], au: ['औ', 'ौ'], a: ['अ', ''], ee: ['ई', 'ी'], ii: ['ई', 'ी'], i: ['इ', 'ि'],
    oo: ['ऊ', 'ू'], uu: ['ऊ', 'ू'], u: ['उ', 'ु'], e: ['ए', 'े'], o: ['ओ', 'ो']
  };
  const CONS_TRIE = buildTrie(Object.entries(CONSONANT_RULES));
  const VOWEL_TRIE = buildTrie(Object.entries(VOWEL_RULES));

  function longest(trie, s, i) {
    let node = trie, hit = null;
    for (let j = i; j < s.length && (node = node.get(s[j])); j++) if (node.value !== undefined) hit = [node.value, j + 1];
    return hit;
  }

  function romanToNepali(word) {
    const s = /^[A-Z][a-z]*$/.test(word) ? word.toLowerCase() : word;
    const low = s.toLowerCase();
    let out = '', open = false; // open: the last letter is a consonant still waiting for its vowel
    for (let i = 0; i < s.length;) {
      const v = longest(VOWEL_TRIE, low, i);
      if (v) {
        // A final single "a" is normally heard as आ: "ma" -> मा
        const finalA = v[0][0] === 'अ' && v[1] === s.length && open;
        out += finalA ? 'ा' : v[0][open ? 1 : 0];
        open = false; i = v[1]; continue;
      }
      const c = longest(CONS_TRIE, s, i) || longest(CONS_TRIE, low, i);
      if (!c) { out += s[i]; i++; open = false; continue; }
      if (open) out += '्';
      out += c[0]; open = true; i = c[1];
    }
    return out.normalize('NFC');
  }

  /* Everyday words whose usual Latin spelling is English, not a transliteration */
  const LOANS = {
    kathmandu: 'काठमाडौं', terai: 'तराई', nepal: 'नेपाल', school: 'स्कुल', college: 'कलेज', bank: 'बैंक', office: 'अफिस', jungle: 'जंगल', hospital: 'अस्पताल',
    doctor: 'डाक्टर', computer: 'कम्प्युटर', mobile: 'मोबाइल', police: 'पुलिस', hotel: 'होटल', bus: 'बस', film: 'फिल्म', ticket: 'टिकट'
  };

  let romanIndex = null;
  function getRomanIndex() {
    if (romanIndex) return romanIndex;
    romanIndex = new Map();
    (FCPro.nepaliData?.words || '').split(' ').forEach((word, rank) => {
      if (!word) return;
      const roman = romanize(word), key = romanKey(roman);
      if (!romanIndex.has(key)) romanIndex.set(key, []);
      romanIndex.get(key).push({ word, roman, rank });
    });
    return romanIndex;
  }

  /** Up to `limit` Nepali words for one Romanized word, best first. */
  function suggest(roman, limit = 5) {
    const typed = roman.trim();
    if (!/^[A-Za-z]+$/.test(typed)) return typed ? [typed] : [];
    const low = typed.toLowerCase();
    const plain = low.replace(/x/g, 'chh').replace(/v/g, 'w').replace(/f/g, 'ph');
    const loose = s => s.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u');
    const ranked = (getRomanIndex().get(romanKey(low)) || [])
      .map(c => ({ word: c.word, cost: distance(plain, c.roman) * 0.15 + distance(loose(plain), loose(c.roman)) * 1.6 + Math.log(c.rank + 3) * 0.75 }))
      .sort((a, b) => a.cost - b.cost)
      .map(c => c.word);
    if (LOANS[low]) ranked.unshift(LOANS[low]);
    const rule = romanToNepali(typed);
    const list = [...new Set(ranked)].slice(0, limit);
    if (!list.includes(rule)) { if (list.length >= limit) list.pop(); list.push(rule); }
    return list;
  }

  /** `picks` maps a lower-case Romanized word to the suggestion the user chose for it. */
  function romanizedToUnicode(text, picks) {
    return String(text || '').replace(/[A-Za-z]+/g, w => picks?.get(w.toLowerCase()) || suggest(w, 1)[0]).replace(/[0-9]/g, d => '०१२३४५६७८९'[d]).replace(/\.(?=\s|$)/g, '।');
  }

  FCPro.nepaliText = { preetiToUnicode, unicodeToPreeti, romanizedToUnicode, romanToNepali, suggest, romanize, labelEnglish };
})(typeof window !== 'undefined' ? window : globalThis);
