/* ============ js/data.js ============
 * Single source of truth for:
 * 1. Regions, Countries, and Tones metadata
 * 2. Arabic orthographic normalization (أإآ -> ا, ة -> ه, ى -> ي, diacritics stripped)
 * 3. Live Render API fetching + fallback seed entries
 */
window.AtlasData = (function () {
  'use strict';

  const API_BASE_URL = 'https://arabic-atlas.onrender.com/api';

  const COUNTRIES = {
    JO: ['الأردن', 'levant'],
    PS: ['فلسطين', 'levant'],
    LB: ['لبنان', 'levant'],
    SY: ['سوريا', 'levant'],
    EG: ['مصر', 'egypt'],
    SD: ['السودان', 'sudan'],
    SA: ['السعودية', 'gulf'],
    KW: ['الكويت', 'gulf'],
    BH: ['البحرين', 'gulf'],
    QA: ['قطر', 'gulf'],
    AE: ['الإمارات', 'gulf'],
    OM: ['عُمان', 'gulf'],
    YE: ['اليمن', 'yemen'],
    MA: ['المغرب', 'maghreb'],
    DZ: ['الجزائر', 'maghreb'],
    TN: ['تونس', 'maghreb'],
    LY: ['ليبيا', 'maghreb'],
    MR: ['موريتانيا', 'maghreb'],
    SO: ['الصومال', 'horn'],
    DJ: ['جيبوتي', 'horn'],
    KM: ['جزر القمر', 'horn'],
    IQ: ['العراق', 'iraq']
  };

  const REGIONS = {
    levant: 'بلاد الشام',
    egypt: 'مصر',
    sudan: 'السودان',
    gulf: 'الخليج',
    yemen: 'اليمن',
    maghreb: 'المغرب العربي',
    horn: 'القرن الأفريقي',
    iraq: 'العراق'
  };

  const RKEYS = Object.keys(REGIONS);
  const TONES = ['محايد', 'ودّي', 'مدح ومجاملة', 'ساخر أو انتقادي'];

  const X = (country, dialect, msa_translation, en) => ({ country, dialect, msa_translation, en });
  const S = (tone, pos, gloss_ar, gloss_en, countries, examples) => ({
    tone,
    pos,
    gloss_ar,
    gloss_en,
    countries: Array.isArray(countries) ? countries : countries.split(' '),
    examples
  });

  const FALLBACK_ENTRIES = [
    {
      id: 'hassa', entry_text: 'هَسّا', normalized: 'هسا',
      root: 'منحوتة من «هذه الساعة»',
      origin: 'من صيغها هَسّه في العراق وهسّع في السودان.',
      senses: [
        S('محايد', 'ظرف زمان', 'الآن، في هذه اللحظة', 'now, right now', 'JO PS IQ', [
          X('JO', 'هسّا بطلع من الدوام، بدّك إشي من الطريق؟', 'سأغادر العمل الآن، هل تريد شيئاً في طريقي؟', "I'm leaving work now. Want me to pick anything up?"),
          X('IQ', 'هسّه وصلت للبيت، خابرني.', 'وصلتُ إلى البيت الآن، فاتصل بي.', 'I just got home, give me a call.')
        ]),
        S('محايد', 'ظرف زمان', 'قبل قليل، للتوّ', 'just a moment ago', 'JO PS IQ', [
          X('PS', 'هسّا كان هون، وين راح؟', 'كان هنا قبل قليل، فأين ذهب؟', 'He was here a second ago. Where did he go?')
        ])
      ],
      equiv: { levant: 'هلّق', egypt: 'دلوقتي', gulf: 'الحين', maghreb: 'دابا / توّا', iraq: 'هسّه' }
    },
    {
      id: 'afya', entry_text: 'عافْيَة', normalized: 'عافيه',
      root: 'ع ف و',
      origin: 'أصلها في الفصحى الصحة والسلامة. في المغرب تدل على النار تلطّفاً في التعبير.',
      senses: [
        S('مدح ومجاملة', 'اسم', 'الصحة والقوة، وتُقال تقديراً لمن يعمل', 'health, strength; said to thank someone for their effort', 'JO PS LB SY IQ SA KW', [
          X('JO', 'يعطيك العافية يا عمّي، تعّبناك معنا.', 'منحك الله العافية يا عمّ، لقد أتعبناك معنا.', "Thank you, sir. We've put you to a lot of trouble.")
        ]),
        S('محايد', 'اسم', 'النار', 'fire', 'MA', [
          X('MA', 'قرّب من العافية باش تسخن.', 'اقترب من النار لتتدفّأ.', 'Come closer to the fire to warm up.')
        ])
      ],
      equiv: {}
    },
    {
      id: 'zalameh', entry_text: 'زَلَمة', normalized: 'زلمه',
      root: 'ز ل م (محل خلاف)',
      origin: 'يربطها بعضهم بالآرامية «صلما» أي الشخص، ويردّها آخرون إلى جذر عربي.',
      senses: [
        S('محايد', 'اسم', 'رجل، شخص', 'man, guy', 'JO PS LB SY IQ', [
          X('JO', 'في زلمة عالباب بيسأل عنك.', 'عند الباب رجل يسأل عنك.', "There's a guy at the door asking for you.")
        ]),
        S('ساخر أو انتقادي', 'اسم', 'تابع لشخص ذي نفوذ', "someone's man, a loyal follower", 'LB SY', [
          X('LB', 'هيدا زلمة المدير، انتبه شو بتحكي قدّامو.', 'هذا من أتباع المدير، فانتبه لما تقوله أمامه.', "That's the manager's man, so watch what you say around him.")
        ])
      ],
      equiv: { egypt: 'راجل', gulf: 'ريّال / رجّال', maghreb: 'راجل' }
    },
    {
      id: 'gada', entry_text: 'جَدَع', normalized: 'جدع',
      root: 'ج ذ ع',
      origin: 'يُرجَّح أنها من «الجَذَع» أي الفتيّ القوي، بإبدال الذال دالاً.',
      senses: [
        S('مدح ومجاملة', 'صفة', 'شهم يُعتمد عليه', 'gallant, dependable', 'EG', [
          X('EG', 'صاحبي طلع جدع ووقف جنبي في الأزمة.', 'تبيّن أن صديقي شهم، فوقف إلى جانبي في الأزمة.', 'My friend proved to be a real one and stood by me.')
        ]),
        S('مدح ومجاملة', 'صفة', 'ماهر، شاطر', 'clever, capable; well done', 'JO PS', [
          X('JO', 'جدع! خلّصت الشغل كله لحالك.', 'أحسنت! أنهيت العمل كله وحدك.', 'Nice one! You finished all the work by yourself.')
        ])
      ],
      equiv: { gulf: 'كفو', iraq: 'سبع' }
    },
    {
      id: 'wayed', entry_text: 'وايِد', normalized: 'وايد',
      root: 'و ج د',
      origin: 'تُفسَّر عادةً بأنها من «واجد» بإبدال الجيم ياءً.',
      senses: [
        S('محايد', 'اسم كمية', 'كثير / جدّاً', 'a lot, very', 'KW BH QA AE OM', [
          X('KW', 'عندي وايد شغل اليوم.', 'لديّ عمل كثير اليوم.', 'I have a lot of work today.'),
          X('AE', 'القهوة وايد حارّة، اصبر شوي.', 'القهوة ساخنة جدّاً، انتظر قليلاً.', 'The coffee is very hot, wait a bit.')
        ])
      ],
      equiv: { levant: 'كتير', egypt: 'كتير أوي', gulf: 'واجد / مرّة', maghreb: 'برشا / بزّاف', iraq: 'هواية' }
    },
    {
      id: 'barsha', entry_text: 'بَرْشا', normalized: 'برشا',
      root: 'غير محسوم',
      origin: 'من أشهر علامات اللهجة التونسية، وأصلها محل خلاف.',
      senses: [
        S('محايد', 'اسم كمية', 'كثير / جدّاً', 'a lot, very much', 'TN', [
          X('TN', 'فمّا برشا ناس في المارشي اليوم.', 'في السوق أناس كثيرون اليوم.', 'There are lots of people at the market today.')
        ])
      ],
      equiv: { levant: 'كتير', egypt: 'كتير', gulf: 'وايد', maghreb: 'بزّاف (المغرب والجزائر)', iraq: 'هواية' }
    },
    {
      id: 'mashi', entry_text: 'ماشي', normalized: 'ماشي',
      root: 'م ش ي / ما + شي',
      origin: 'صورة واحدة لأصلين: اسم فاعل من المشي، وأداة نفي مركّبة في المغرب العربي.',
      senses: [
        S('ودّي', 'أداة جواب', 'حسناً، موافق', 'okay, alright', 'EG JO PS LB SY', [
          X('EG', 'ماشي، هكلّمك بالليل.', 'حسناً، سأتصل بك ليلاً.', "Okay, I'll call you tonight.")
        ]),
        S('محايد', 'أداة نفي', 'ليس', 'not', 'MA DZ', [
          X('MA', 'ماشي مشكل، نتلاقاو غدّا.', 'لا مشكلة، نلتقي غداً.', "No problem, we'll meet tomorrow.")
        ])
      ],
      equiv: { gulf: 'زين / أوكي', iraq: 'ماشي / صار' }
    },
    {
      id: 'khosh', entry_text: 'خوش', normalized: 'خوش',
      root: 'دخيلة',
      origin: 'من الفارسية «خوش» أي حسن وطيّب.',
      senses: [
        S('مدح ومجاملة', 'صفة', 'جيّد، طيّب', 'good, nice, decent', 'IQ KW', [
          X('IQ', 'صديقك خوش ولد.', 'صديقك شابّ طيّب.', 'Your friend is a good guy.')
        ])
      ],
      equiv: { levant: 'منيح', egypt: 'كويّس', gulf: 'زين', maghreb: 'مزيان / باهي' }
    }
  ];

  const ENTRIES = [...FALLBACK_ENTRIES];

  const MEANINGS = [
    { name: 'الآن', w: ['هلّق / هسّا', 'دلوقتي', 'الحين', 'دابا / توّا', 'هسّه'], ex: ['هسّا بطلع من الدوام.', 'أنا جاي دلوقتي.', 'الحين أجي.', 'دابا نجي.', 'هسّه وصلت للبيت.'] },
    { name: 'كثير', w: ['كتير', 'كتير أوي', 'وايد', 'برشا / بزّاف', 'هواية'], ex: ['في ناس كتير.', 'في ناس كتير أوي.', 'عندي وايد شغل.', 'فمّا برشا ناس.', 'عندي هواية شغل.'] },
    { name: 'جيّد', w: ['منيح', 'كويّس', 'زين', 'مزيان', 'خوش'], ex: ['الأكل منيح.', 'الفيلم كويّس.', 'كل شي زين.', 'الأتاي مزيان.', 'خوش ولد.'] },
    { name: 'رجل / شخص', w: ['زلمة', 'راجل / جدع', 'ريّال', 'راجل', 'زلمة'], ex: ['في زلمة عالباب.', 'صاحبي طلع جدع.', 'ريّال كفو.', 'راجل مزيان.', 'هذا الزلمة خوش آدمي.'] }
  ];

  const PAIRS = [
    { id: 'afya', word: 'عافية', a: ['بلاد الشام', 'الصحة والقوة', 'يعطيك العافية.', 0], b: ['المغرب', 'النار', 'قرّب من العافية باش تسخن.', 1] },
    { id: 'mashi', word: 'ماشي', a: ['مصر', 'حسناً', 'ماشي، هكلّمك بالليل.', 0], b: ['المغرب', 'ليس', 'ماشي مشكل.', 1] }
  ];

  /* ============ ARABIC NORMALIZATION & SEARCH ============ */
  const DIACRITIC = /[ً-ٰٟـ]/;
  const FOLD = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي', 'ؤ': 'و', 'ئ': 'ي' };

  function fold(str) {
    let out = '';
    const map = [];
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (DIACRITIC.test(c)) continue;
      out += (FOLD[c] || c).toLowerCase();
      map.push(i);
    }
    return { out, map };
  }

  const norm = s => fold(String(s || '')).out.trim();
  const esc = s => String(s || '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  function hl(str, q) {
    if (!q) return esc(str);
    const { out, map } = fold(String(str || ''));
    const i = out.indexOf(q);
    if (i < 0) return esc(str);
    const a = map[i];
    let b = map[i + q.length - 1] + 1;
    while (b < str.length && DIACRITIC.test(str[b])) b++;
    return esc(str.slice(0, a)) + '<mark>' + esc(str.slice(a, b)) + '</mark>' + esc(str.slice(b));
  }

  function rank(e, q) {
    if (!q) return 0;
    const has = list => list.some(t => norm(t).includes(q));
    if (has([e.entry_text, e.normalized])) return 1;
    if (has(Object.values(e.equiv || {}))) return 2;
    if (has(e.senses.flatMap(s => [s.gloss_ar, s.gloss_en]))) return 3;
    if (has(e.senses.flatMap(s => s.examples.flatMap(x => [x.dialect, x.msa_translation, x.en])))) return 4;
    return -1;
  }

  const countriesOf = r => Object.keys(COUNTRIES).filter(c => COUNTRIES[c][1] === r);
  const regionsOf = s => [...new Set((s.countries || []).filter(c => COUNTRIES[c]).map(c => COUNTRIES[c][1]))];
  const entryRegions = e => RKEYS.filter(r => e.senses.some(s => regionsOf(s).includes(r)));
  const entryCount = n => (n === 0 ? 'لا مداخل' : n === 1 ? 'مدخل واحد' : n === 2 ? 'مدخلان' : n <= 10 ? n + ' مداخل' : n + ' مدخلاً');

  const CODE_ALIASES = {
    JO: 'JO', AMM: 'JO', SAL: 'JO',
    PS: 'PS', JER: 'PS',
    LB: 'LB', BEI: 'LB',
    SY: 'SY', DAM: 'SY', ALE: 'SY',
    EG: 'EG', CAI: 'EG', ALX: 'EG', ASW: 'EG',
    SD: 'SD', KHA: 'SD',
    IQ: 'IQ', BAG: 'IQ', BAS: 'IQ', MOS: 'IQ',
    SA: 'SA', RIY: 'SA', JED: 'SA',
    KW: 'KW', BH: 'BH',
    QA: 'QA', DOH: 'QA',
    AE: 'AE',
    OM: 'OM', MUS: 'OM',
    YE: 'YE', SAN: 'YE',
    MA: 'MA', RAB: 'MA', FES: 'MA',
    DZ: 'DZ', ALG: 'DZ',
    TN: 'TN', TUN: 'TN', SFA: 'TN',
    LY: 'LY', TRI: 'LY', BEN: 'LY',
    MR: 'MR',
    SO: 'SO',
    DJ: 'DJ',
    KM: 'KM'
  };

  function extractCode(d) {
    if (!d) return '';
    const key = String(d).trim().toUpperCase();
    return CODE_ALIASES[key] || '';
  }

  function mapApiEntry(raw) {
    const entryId = raw.entryId ?? raw.id;
    const id = String(entryId || raw.senseId || Math.random().toString(36).slice(2));
    const entry_text = raw.headword || raw.entry_text || '';
    const rawCodes = Array.isArray(raw.dialectCodes) ? raw.dialectCodes : [raw.dialectCode || ''];
    const codes = [...new Set(rawCodes.map(extractCode).filter(c => COUNTRIES[c]))];
    const finalCodes = codes.length ? codes : ['JO'];

    const glossAr = raw.definitionAr || raw.glossEn || '—';
    const glossEn = raw.glossEn || raw.definitionEn || '';
    let examples = [];
    if (raw.examplesJson) {
      try {
        const parsed = typeof raw.examplesJson === 'string'
          ? JSON.parse(raw.examplesJson)
          : raw.examplesJson;
        if (Array.isArray(parsed) && parsed.length) {
          examples = parsed
            .filter(ex => ex && ex.exampleText)
            .map(ex => {
              const cc = extractCode(ex.dialectCode) || finalCodes[0];
              return X(cc, ex.exampleText, ex.msaTranslation || '', '');
            });
        }
      } catch (e) {
        console.warn('Could not parse examplesJson:', e);
      }
    }
    if (!examples.length && raw.exampleText) {
      examples = [X(finalCodes[0], raw.exampleText, raw.msaTranslation || '', '')];
    }

    return {
      id,
      entryId,
      entry_text,
      normalized: raw.normalizedText || norm(entry_text),
      createdBy: raw.createdBy || null,
      aiSuggested: raw.createdBy === 'ai_compare',
      root: '—',
      origin: raw.dialectNamesAr && raw.dialectNamesAr.length
        ? 'المدن المسجّلة: ' + raw.dialectNamesAr.join('، ')
        : 'من قاعدة بيانات لَهَجاتُنا.',
      senses: [S(raw.tone || 'محايد', 'تعبير', glossAr, glossEn, finalCodes, examples)],
      equiv: {}
    };
  }

  async function loadFromApi() {
    try {
      const res = await fetch(`${API_BASE_URL}/entries?limit=50000`);
      if (!res.ok) return false;
      const data = await res.json();
      const items = Array.isArray(data) ? data : (data.items || data.entries || []);
      if (items.length > 0) {
        const mapped = items.map(mapApiEntry).filter(e => e.entry_text);
        if (mapped.length > 0) {
          const byEntry = new Map();
          for (const e of mapped) {
            const key = e.entryId != null ? e.entryId : e.id;
            const prev = byEntry.get(key);
            if (prev) {
              prev.senses.push(...e.senses);
              if (e.aiSuggested) prev.aiSuggested = true;
            } else {
              byEntry.set(key, e);
            }
          }
          ENTRIES.length = 0;
          ENTRIES.push(...byEntry.values());
          return true;
        }
      }
    } catch (err) {
      console.warn('Render API unavailable or waking up; using fallback entries.', err);
    }
    return false;
  }

  async function submitNewEntry(payload) {
    const selectedCodes = (payload.countries && payload.countries.length)
      ? payload.countries
      : [payload.country];

    const createdBy = payload.createdBy || 'community_user';

    const localEntry = {
      id: 'new-' + Date.now(),
      entry_text: payload.entry_text,
      normalized: norm(payload.entry_text),
      createdBy,
      aiSuggested: createdBy === 'ai_compare',
      root: 'قيد المراجعة',
      origin: 'مقترح من مستخدم — بانتظار اعتماد المشرف.',
      pending: true,
      senses: [
        S(payload.tone, 'تعبير', payload.gloss_ar, payload.gloss_en || '', selectedCodes, [
          X(selectedCodes[0], payload.example, payload.msa, '')
        ])
      ],
      equiv: {}
    };

    try {
      const dialectRes = await fetch(`${API_BASE_URL}/dialects`);
      if (!dialectRes.ok) {
        throw new Error(`Failed to fetch dialects (${dialectRes.status})`);
      }
      const dialects = await dialectRes.json();
      const matchedIds = selectedCodes
        .map(code => dialects.find(d => (d.code || '').toUpperCase() === (code || '').toUpperCase()))
        .filter(Boolean)
        .map(d => d.dialectId);

      if (!matchedIds.length) {
        throw new Error(`Unknown dialect code: ${selectedCodes.join(', ')}`);
      }

      const headers = { 'Content-Type': 'application/json' };
      const token = window.AtlasAuth ? window.AtlasAuth.getToken() : null;
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${API_BASE_URL}/entries`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          headword: payload.entry_text,
          definitionAr: payload.gloss_ar,
          glossEn: payload.gloss_en || null,
          dialectId: matchedIds[0],
          dialectIds: matchedIds,
          city: payload.city || null,
          tone: payload.tone,
          exampleText: payload.example || null,
          msaTranslation: payload.msa || null,
          createdBy
        })
      });

      if (!res.ok) {
        throw new Error(res.status === 401
          ? 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً.'
          : 'تعذّر إرسال الكلمة، حاول مجدداً.');
      }
    } catch (err) {
      throw new Error(err.message && !/fetch/i.test(err.message)
        ? err.message
        : 'تعذّر الاتصال بالخادم، حاول بعد قليل.');
    }

    ENTRIES.unshift(localEntry);
    return localEntry;
  }

  return {
    API_BASE_URL,
    COUNTRIES,
    REGIONS,
    RKEYS,
    TONES,
    ENTRIES,
    MEANINGS,
    PAIRS,
    fold,
    norm,
    esc,
    hl,
    rank,
    countriesOf,
    regionsOf,
    entryRegions,
    entryCount,
    loadFromApi,
    submitNewEntry
  };
})();