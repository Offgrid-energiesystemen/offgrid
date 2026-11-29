/* Offgrid energiesystemen – scroll-animaties
   Laat elementen met de class "og-reveal" verschijnen zodra ze in beeld komen.
   Werkt in alle moderne browsers (Chrome, Edge, Safari, Firefox). */
(function () {
  var items = document.querySelectorAll('.og-reveal');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduce || !('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('is-visible'); });
    return;
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });

  items.forEach(function (el) { observer.observe(el); });
})();

/* Offgrid energiesystemen – bespaarcheck
   Rekent met dezelfde uitgangspunten als de rekentool: het gas wordt gesplitst in koken, warm water
   en ruimteverwarming, de warmtepomp is hybride of volledig elektrisch (afhankelijk van het
   energielabel en de afgifte) en het zelfgebruik van de opwek volgt het verbruiksprofiel.
   De bandbreedte komt niet uit een vaste marge maar uit de vragen die nog open zijn: een onbekend
   energielabel en een leeg verbruikscijfer. Pas hier de uitgangspunten aan als de energieprijzen
   veranderen. */
(function () {
  var PRIJS_STROOM = 0.27;          // € per kWh, gemiddeld
  var PRIJS_GAS = 1.35;            // € per m³
  var TERUGLEVERVERGOEDING = 0.03; // € per kWh, na het einde van de salderingsregeling
  var PRIJSVERSCHIL = 0.10;        // € per kWh, verschil tussen dure en goedkope uren bij een dynamisch contract
  var EV_KWH = 2500;               // kWh per jaar die een elektrische auto thuis laadt
  var NOOD_RESERVE = 0.85;         // met noodstroom houdt de batterij een deel van de capaciteit achter de hand

  // Aandeel van de opwek dat je direct zelf gebruikt, zonder batterij: thuis 45%, deels 35%,
  // werk 25%. Heeft de woning al een batterij, dan verschuift die nog een klein deel.
  var ZELF = { thuis: 0.45, deels: 0.35, werk: 0.25 };
  var ZELF_BAT = 0.15;
  var ZELF_MAX = 0.75;

  // Gas splitsen zoals de rekentool: koken, warm water en de rest voor ruimteverwarming.
  var PERSONEN = 3;                 // het aantal bewoners wordt hier niet gevraagd
  var KOKEN_MAX = 30;               // m³ per jaar
  var WATER_PER_PERSOON = 90;       // m³ per jaar
  var WATER_MAX_AANDEEL = 0.40;     // nooit meer dan 40% van het gas aan warm water toerekenen
  var WARMTE_PER_M3 = 8.8;          // nuttige warmte ruimteverwarming per m³ gas
  var TAPWATER_PER_M3 = 7.5;        // nuttige warmte warm water per m³ gas
  var VASTE_GASKOSTEN = 221.79 + 100; // netbeheerkosten + vaste leveringskosten gas vallen weg
  var SCOP = { rad: 3.2, mix: 3.8, lt: 4.2 };

  var root = document.getElementById('bespaarcheck');
  if (!root || !document.getElementById('bc-range')) return;

  // kwh = stroomverbruik, gas = gasverbruik, pv = opwek zonnepanelen, bat = batterij in kWh
  var types = {
    flat:   { kwh: 2000, gas: 650,  pv: 1000, bat: 5 },
    tussen: { kwh: 2700, gas: 1000, pv: 2700, bat: 8 },
    hoek:   { kwh: 3000, gas: 1300, pv: 3100, bat: 10 },
    vrij:   { kwh: 3600, gas: 1900, pv: 4300, bat: 12 }
  };
  // label is wat de rekenkern nodig heeft (goed = A of beter, b = B, redelijk = C, slecht = D of
  // lager, weetniet = onbekend); klasse is de balk die de bezoeker heeft aangeklikt.
  var state = { type: 'tussen', label: 'b', klasse: 'B', afgifte: 'mix', profiel: 'deels', has: {}, nood: false };

  var kwhIn = document.getElementById('bc-kwh');
  var gasIn = document.getElementById('bc-gas');
  var rangeEl = document.getElementById('bc-range');
  var linesEl = document.getElementById('bc-lines');
  var whyEl = document.getElementById('bc-why');
  var emptyEl = document.getElementById('bc-empty');
  var noodEl = document.getElementById('bc-nood');
  document.getElementById('bc-assump').textContent =
    '€ ' + fmt(PRIJS_STROOM) + ' per kWh, € ' + fmt(PRIJS_GAS) + ' per m³ gas, € ' + fmt(TERUGLEVERVERGOEDING) +
    ' per kWh terugleververgoeding na het einde van de salderingsregeling op 1 januari 2027 en voor slim regelen een dynamisch energiecontract';

  function fmt(n) { return n.toFixed(2).replace('.', ','); }
  function eur(n) { return '€ ' + Math.round(n).toLocaleString('nl-NL'); }
  function round(n, step) { return Math.round(n / step) * step; }

  // Waarde van slim regelen, voor het systeem zoals het na het advies is
  function ems(t, kwh, wpKwh, has) {
    var parts = [];
    // 1. Zonnestroom slim inzetten: 10% van de opwek naar eigen gebruik in plaats van terugleveren
    parts.push(['Zonnestroom zelf gebruiken', 0.10 * t.pv * (PRIJS_STROOM - TERUGLEVERVERGOEDING)]);
    // 2. Batterij laden in goedkope uren en ontladen in dure uren: 200 cycli per jaar, 60% van de capaciteit
    parts.push(['Batterij laden als stroom goedkoop is', 200 * 0.6 * t.bat * 0.9 * PRIJSVERSCHIL * (state.nood ? NOOD_RESERVE : 1)]);
    // 3. Warmtepomp draait vaker op zonnestroom en in goedkope uren; wpKwh is het stroomverbruik van de pomp
    if (wpKwh > 0) parts.push(['Warmtepomp op goedkope uren', wpKwh * 0.3 * PRIJSVERSCHIL]);
    // 4. Auto laden in de goedkoopste uren en op zonnestroom
    if (has.ev) parts.push(['Auto slim laden', EV_KWH * 0.8 * PRIJSVERSCHIL]);
    // 5. Inzicht in verbruik en minder sluipverbruik
    parts.push(['Inzicht en minder sluipverbruik', 0.04 * kwh * PRIJS_STROOM]);
    return parts;
  }

  // Eén volledige berekening voor één set aannames; de bandbreedte roept hem twee keer aan.
  function reken(v) {
    var t = types[state.type], has = state.has;
    var kwh = v.kwh, gas = v.gas, iso = v.iso, afg = v.afgifte;
    var parts = [], wpKwh = 0;

    if (!has.pv) {
      // Zelfgebruik volgt het verbruiksprofiel. Heeft de woning al een batterij, dan verschuift die
      // nog een klein deel; de besparing van een nieuwe batterij zit in de batterijregel hieronder.
      var zelf = Math.min(ZELF_MAX, ZELF[state.profiel] + (has.bat ? ZELF_BAT : 0));
      parts.push([state.type === 'flat' ? 'Zonnepanelen (bij een geschikt dak)' : 'Zonnepanelen',
        zelf * t.pv * PRIJS_STROOM + (1 - zelf) * t.pv * TERUGLEVERVERGOEDING]);
    }
    // Noodstroom gewenst: altijd een batterij in het advies. De besparing hangt aan de capaciteit:
    // 250 cycli per jaar en 90% van de capaciteit bruikbaar, niet aan een percentage van de opwek.
    if (!has.bat) parts.push([state.nood ? 'Thuisbatterij met noodstroom' : 'Thuisbatterij',
      250 * 0.9 * t.bat * PRIJSVERSCHIL * (state.nood ? NOOD_RESERVE : 1)]);

    // Gas splitsen en de warmtepomp kiezen, net als de rekentool. wpKwh is het stroomverbruik van de
    // pomp en gaat ook naar de EMS-regel; die rekent niet met de helft van het gas. De aftrek voor
    // warm water is begrensd op 40% van het gas, zodat een kleine woning niet te veel gas aan
    // tapwater toerekent.
    if (gas > 0 && iso) {
      var koken = Math.min(KOKEN_MAX, 0.30 * gas);
      var water = Math.min(gas - koken, WATER_PER_PERSOON * PERSONEN, WATER_MAX_AANDEEL * gas);
      var heat  = Math.max(0, gas - koken - water);
      var lt = afg === 'lt', scop = SCOP[afg] || SCOP.rad;
      // A+ t/m A altijd volledig elektrisch, B alleen met lagetemperatuurafgifte, C nooit.
      // "Deels vloerverwarming" telt niet als lage temperatuur: een deel van de afgifte is dan nog
      // radiatorenwerk, en dan wordt B bewust hybride.
      var volledig = iso === 'goed' || (iso === 'b' && lt);
      if (volledig) {
        wpKwh = heat * WARMTE_PER_M3 / scop + water * TAPWATER_PER_M3 / 2.5;
        if (!has.wp) parts.push(['Volledig elektrische warmtepomp',
          heat * PRIJS_GAS + water * PRIJS_GAS - wpKwh * PRIJS_STROOM + VASTE_GASKOSTEN, null,
          'Alle verwarming en warm water van het gas af. Dat kan alleen als je woning goed genoeg geïsoleerd is; dat controleren we bij de opname.']);
      } else {
        var dek = iso === 'slecht' ? 0.50 : 0.62;
        wpKwh = heat * dek * WARMTE_PER_M3 / scop;
        if (!has.wp) parts.push(['Hybride warmtepomp', heat * dek * PRIJS_GAS - wpKwh * PRIJS_STROOM]);
      }
    }

    if (!has.ems) {
      var emsParts = ems(t, kwh, wpKwh, has);
      parts.push(['Slim regelen met EMS', emsParts.reduce(function (s, p) { return s + p[1]; }, 0), emsParts]);
    }

    parts = parts.filter(function (p) { return p[1] > 0; });
    return { parts: parts, total: parts.reduce(function (s, p) { return s + p[1]; }, 0) };
  }

  function calc() {
    var t = types[state.type];
    var kwhIngevuld = parseFloat(kwhIn.value) > 0;
    var gasIngevuld = gasIn.value !== '' && parseFloat(gasIn.value) >= 0;
    var kwh = kwhIngevuld ? parseFloat(kwhIn.value) : t.kwh;
    var gas = gasIngevuld ? parseFloat(gasIn.value) : t.gas;
    kwhIn.placeholder = 'Bijv. ' + t.kwh.toLocaleString('nl-NL');
    gasIn.placeholder = 'Bijv. ' + t.gas.toLocaleString('nl-NL');

    // De bandbreedte loopt van de ongunstige naar de gunstige variant van de vragen die nog open
    // zijn: het energielabel en de twee verbruikscijfers.
    var onzeker = [];
    var laagW = { kwh: kwh, gas: gas, iso: state.label, afgifte: state.afgifte };
    var hoogW = { kwh: kwh, gas: gas, iso: state.label, afgifte: state.afgifte };

    if (state.label === 'weetniet') {
      laagW.iso = 'slecht'; hoogW.iso = 'goed';        // onbekend label: beide kanten op
      onzeker.push('het energielabel');
    } else {
      laagW.iso = hoogW.iso = state.label;
    }
    if (!kwhIngevuld) { laagW.kwh = kwh * 0.85; hoogW.kwh = kwh * 1.15; onzeker.push('je stroomverbruik'); }
    if (!gasIngevuld) { laagW.gas = gas * 0.85; hoogW.gas = gas * 1.15; onzeker.push('je gasverbruik'); }

    var laag = reken(laagW), hoog = reken(hoogW);
    var onder = laag.total * 0.92;    // altijd 8% marge: het zijn gemiddelden
    var boven = hoog.total;

    // De posten tonen we voor de gekozen (midden)variant; bij een onbekend label is dat C.
    var mid = reken({ kwh: kwh, gas: gas, iso: state.label === 'weetniet' ? 'redelijk' : state.label, afgifte: state.afgifte });

    linesEl.innerHTML = '';
    mid.parts.forEach(function (p) {
      var li = document.createElement('li');
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;gap:16px';
      var a = document.createElement('span'); a.textContent = p[0];
      var b = document.createElement('span'); b.textContent = eur(round(p[1], 10)); b.style.cssText = 'font-weight:700;white-space:nowrap';
      row.appendChild(a); row.appendChild(b); li.appendChild(row);
      if (p[2]) {
        var sub = document.createElement('ul');
        p[2].forEach(function (q) {
          if (q[1] < 5) return;
          var s = document.createElement('li');
          var x = document.createElement('span'); x.textContent = q[0];
          var y = document.createElement('span'); y.textContent = eur(round(q[1], 5));
          s.appendChild(x); s.appendChild(y); sub.appendChild(s);
        });
        li.appendChild(sub);
      }
      // Hybride of volledig elektrisch: laat het verschil zien in plaats van het te vragen. De
      // bezoeker kiest dit niet zelf; het hangt van de schil af. Het alternatief komt uit dezelfde
      // rekenfunctie, met het label op 'goed' — geen tweede formule ernaast.
      if (p[0].indexOf('armtepomp') > -1) {
        var isVolledig = p[0].indexOf('Volledig') > -1;
        var alt = reken({ kwh: kwh, gas: gas, iso: 'goed', afgifte: state.afgifte });
        var altWp = alt.parts.filter(function (q) { return q[0].indexOf('armtepomp') > -1; })[0];
        var extra = document.createElement('ul');
        var regel = function (tekst, waarde) {
          var r = document.createElement('li');
          var x = document.createElement('span'); x.textContent = tekst;
          var y = document.createElement('span'); y.textContent = waarde;
          r.appendChild(x); r.appendChild(y); extra.appendChild(r);
        };
        if (!isVolledig && altWp) {
          // Bij een onbekend label houdt deze regel zijn eigen tekst: daar is "hybride of volledig"
          // juist de vraag die nog openstaat.
          if (state.label === 'weetniet' && state.afgifte === 'lt') {
            regel('of volledig elektrisch (label B of beter)', eur(round(altWp[1], 10)));
          } else {
            regel('Met label B of beter: volledig elektrisch', eur(round(altWp[1], 10)));
          }
        }
        if (isVolledig) regel('Geen gasaansluiting meer nodig', 'vastrecht vervalt');
        if (extra.children.length) li.appendChild(extra);
      }
      // Toelichting onder een post, bijvoorbeeld de voorwaarde bij volledig elektrisch verwarmen.
      if (p[3]) {
        var note = document.createElement('p');
        note.className = 'klein';
        note.style.cssText = 'margin:8px 0 0';
        note.textContent = p[3];
        li.appendChild(note);
      }
      linesEl.appendChild(li);
    });

    // Naar buiten afronden, zodat de posten er altijd binnen vallen.
    rangeEl.textContent = mid.parts.length
      ? eur(Math.floor(onder / 50) * 50) + ' – ' + eur(Math.ceil(boven / 50) * 50)
      : 'Al goed op weg';

    // Waarom de bandbreedte zo breed is — en wat hem smaller maakt.
    var pct = boven > 0 ? Math.round((1 - onder / boven) * 100) : 0;
    if (!mid.parts.length) {
      whyEl.innerHTML = '';
    } else if (onzeker.length) {
      var zin = '<b>De bandbreedte is ' + pct + '% breed</b> omdat we nog niet weten: ' +
        (onzeker.length > 1 ? onzeker.slice(0, -1).join(', ') + ' en ' + onzeker[onzeker.length - 1] : onzeker[0]) +
        '. Vul dat in voor een scherper getal.';
      if (state.label === 'weetniet') {
        zin += '<br><br>Met label <b>A of beter</b> zou het ' + eur(round(hoog.total, 50)) +
               ' zijn; met <b>D of lager</b> ' + eur(round(laag.total, 50)) +
               '. Het verschil zit in de warmtepomp: volledig elektrisch of hybride.';
      }
      whyEl.innerHTML = zin;
    } else {
      whyEl.innerHTML = '<b>De bandbreedte is ' + pct + '% breed</b> en komt van de gemiddelden per woningtype. ' +
        'Alle vragen zijn ingevuld.';
    }

    noodEl.hidden = !state.nood;
    noodEl.textContent = !state.nood ? '' : state.has.bat
      ? 'Noodstroom: met je bestaande batterij kan dat vaak ook. Daarvoor zijn een omvormer met noodstroomfunctie en een omschakelaar in de meterkast nodig; dat bekijken we in het adviesgesprek.'
      : 'Noodstroom: een thuisbatterij met noodstroomfunctie houdt bij een storing de belangrijkste groepen een dag of langer aan. Hij houdt daarvoor een deel van zijn capaciteit achter de hand, dus de besparing is iets lager. Noodstroom zelf levert geen geld op, maar maakt je minder afhankelijk van het net.';
    emptyEl.hidden = mid.parts.length > 0;
    linesEl.hidden = mid.parts.length === 0;
  }

  root.querySelectorAll('[data-type]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.type = btn.getAttribute('data-type');
      root.querySelectorAll('[data-type]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      calc();
    });
  });
  root.querySelectorAll('[data-label]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.label = btn.getAttribute('data-label');
      state.klasse = btn.textContent.trim();
      root.querySelectorAll('[data-label]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      calc();
    });
  });
  root.querySelectorAll('[data-afgifte]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.afgifte = btn.getAttribute('data-afgifte');
      root.querySelectorAll('[data-afgifte]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      calc();
    });
  });
  root.querySelectorAll('[data-profiel]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.profiel = btn.getAttribute('data-profiel');
      root.querySelectorAll('[data-profiel]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      calc();
    });
  });
  root.querySelectorAll('[data-feat]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-feat');
      state.has[id] = !state.has[id];
      btn.setAttribute('aria-pressed', String(!!state.has[id]));
      calc();
    });
  });
  root.querySelectorAll('[data-nood]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.nood = btn.getAttribute('data-nood') === 'ja';
      root.querySelectorAll('[data-nood]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      calc();
    });
  });
  kwhIn.addEventListener('input', calc);
  gasIn.addEventListener('input', calc);

  // De keuzes mogen in de URL staan, zodat je een variant kunt delen en testen. De rekentool linkt
  // met isolatie=goed|redelijk|slecht; het label zelf kan ook met klasse=A++++ t/m G.
  (function () {
    if (!window.URLSearchParams) return;
    var q = new URLSearchParams(location.search);
    var KLASSE_ISO = { 'A++++': 'goed', 'A+++': 'goed', 'A++': 'goed', 'A+': 'goed', 'A': 'goed',
                       'B': 'b', 'C': 'redelijk', 'D': 'slecht', 'E': 'slecht', 'F': 'slecht', 'G': 'slecht' };
    var LABEL_KLASSE = { goed: 'A', b: 'B', redelijk: 'C', slecht: 'D', weetniet: 'Weet ik niet' };
    if (q.has('type') && types[q.get('type')]) state.type = q.get('type');
    if (q.has('afgifte') && SCOP[q.get('afgifte')]) state.afgifte = q.get('afgifte');
    if (q.has('profiel') && ZELF[q.get('profiel')] !== undefined) state.profiel = q.get('profiel');
    if (q.has('kwh')) kwhIn.value = q.get('kwh');
    if (q.has('gas')) gasIn.value = q.get('gas');
    if (q.has('nood')) state.nood = q.get('nood') === 'ja';
    if (q.has('heeft') && q.get('heeft')) q.get('heeft').split(',').forEach(function (f) { if (f) state.has[f] = true; });
    if (q.has('label') && LABEL_KLASSE[q.get('label')]) { state.label = q.get('label'); state.klasse = LABEL_KLASSE[state.label]; }
    if (q.has('klasse')) {
      state.klasse = q.get('klasse');
      state.label = KLASSE_ISO[state.klasse] || (state.klasse === 'weetniet' ? 'weetniet' : state.label);
      if (state.klasse === 'weetniet') state.klasse = LABEL_KLASSE.weetniet;
    }
    var iso = q.get('isolatie');
    if (iso === 'goed' || iso === 'redelijk' || iso === 'slecht') {
      state.label = iso;
      state.klasse = LABEL_KLASSE[iso];
    }
    root.querySelectorAll('[data-type]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-type') === state.type)); });
    root.querySelectorAll('[data-label]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.textContent.trim() === state.klasse)); });
    root.querySelectorAll('[data-afgifte]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-afgifte') === state.afgifte)); });
    root.querySelectorAll('[data-profiel]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-profiel') === state.profiel)); });
    root.querySelectorAll('[data-feat]').forEach(function (b) { b.setAttribute('aria-pressed', String(!!state.has[b.getAttribute('data-feat')])); });
    root.querySelectorAll('[data-nood]').forEach(function (b) { b.setAttribute('aria-pressed', String((b.getAttribute('data-nood') === 'ja') === state.nood)); });
  })();

  calc();
})();

/* Offgrid energiesystemen – ankerlinks niet onder de vaste header laten vallen
   De kop van elke sectie komt 24px onder de header te staan. */
(function () {
  var header = document.querySelector('header');
  if (!header) return;
  // positie in de pagina zonder animatie-verschuivingen (transforms tellen niet mee)
  function top(n) { var t = 0; while (n) { t += n.offsetTop; n = n.offsetParent; } return t; }
  function update() {
    var h = header.offsetHeight;
    document.querySelectorAll('#top, main [id], section[id]').forEach(function (el) {
      if (top(el) < 2 * h) { el.style.scrollMarginTop = top(el) + 'px'; return; } // bovenaan de pagina: helemaal naar boven
      var kop = el.querySelector('h1, h2');
      var binnen = kop ? top(kop) - top(el) : 0;
      el.style.scrollMarginTop = Math.round(h + 24 - binnen) + 'px';
    });
  }
  update();
  window.addEventListener('resize', update);
  window.addEventListener('load', update);
  // het logo (#top) gaat altijd helemaal naar boven
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#top"]');
    if (!a) return;
    e.preventDefault();
    var smooth = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
    if (history.replaceState) history.replaceState(null, '', '#top');
  });
})();

/* Offgrid energiesystemen – teamfoto
   Standaard staat "Ons verhaal" open. Klik op een stip (of tab) om een teamlid te tonen.
   De teksten van het team staan in index.html, in het blok met id="team-data". */
(function () {
  var dataEl = document.getElementById('team-data');
  if (!dataEl) return;
  var team = JSON.parse(dataEl.textContent);
  var root = document.getElementById('over-ons');
  var story = document.getElementById('team-story');
  var person = document.getElementById('team-person');
  var els = {
    ai: document.getElementById('team-ai'),
    name: document.getElementById('team-name'),
    role: document.getElementById('team-role'),
    text: document.getElementById('team-text'),
    skills: document.getElementById('team-skills')
  };

  function show(id) {
    var p = team.filter(function (t) { return t.id === id; })[0] || null;
    story.hidden = !!p;
    person.hidden = !p;
    if (p) {
      els.ai.hidden = !p.ai;
      els.name.textContent = p.name;
      els.role.textContent = p.role;
      els.text.innerHTML = '';
      p.text.forEach(function (t) {
        var para = document.createElement('p'); para.style.margin = '0'; para.textContent = t; els.text.appendChild(para);
      });
      if (els.skills) {
        els.skills.innerHTML = '';
        p.skills.forEach(function (s) {
          var li = document.createElement('li'); li.textContent = s; els.skills.appendChild(li);
        });
        els.skills.hidden = p.skills.length === 0;
      }
    }
    var current = p ? p.id : 'verhaal';
    root.querySelectorAll('.og-hot').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-person') === current));
    });
    root.querySelectorAll('.og-tab').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.getAttribute('data-person') === current));
    });
  }

  root.querySelectorAll('[data-person]').forEach(function (b) {
    b.addEventListener('click', function () {
      show(b.getAttribute('data-person'));
      var panel = document.getElementById('team-panel');
      if (panel && window.innerWidth < 1000 && panel.getBoundingClientRect().top > window.innerHeight * 0.6) {
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
  show('verhaal');
})();

/* Offgrid energiesystemen – mobiel menu */
(function () {
  var btn = document.querySelector('.og-burger');
  var menu = document.getElementById('og-mobile-menu');
  if (!btn || !menu) return;
  var path = btn.querySelector('path');
  function set(open) {
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Menu sluiten' : 'Menu openen');
    path.setAttribute('d', open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16');
  }
  btn.addEventListener('click', function () { set(menu.hidden); });
  menu.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { set(false); }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { set(false); btn.focus(); } });
  window.addEventListener('resize', function () { if (window.innerWidth > 900) set(false); });
})();

/* Offgrid energiesystemen – contactformulier
   Aanvragen gaan via FormSubmit naar het adres hieronder. */
(function () {
  var ONTVANGER = 'info@offgridenergiesystemen.nl';
  var form = document.getElementById('og-contact');
  if (!form || !window.fetch) return;
  var btn = document.getElementById('og-contact-btn');
  var status = document.getElementById('og-contact-status');
  var done = document.getElementById('og-contact-done');
  document.getElementById('og-contact-again').addEventListener('click', function () {
    done.hidden = true;
    form.hidden = false;
    status.hidden = true;
    document.getElementById('naam').focus();
  });
  function melding(tekst, ok) {
    status.hidden = false;
    status.textContent = tekst;
    status.style.background = ok ? '#E3F6EE' : '#FBE9E9';
    status.style.color = ok ? '#0E6B47' : '#8A1F1F';
    status.style.borderLeft = '4px solid ' + (ok ? '#16BE7D' : '#C0392B');
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    var data = {};
    new FormData(form).forEach(function (v, k) { data[k] = v; });
    if (data._honey) return; // waarschijnlijk spam
    btn.disabled = true;
    var label = btn.textContent;
    btn.textContent = 'Bezig met versturen…';
    status.hidden = true;
    fetch('https://formsubmit.co/ajax/' + ONTVANGER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(data)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || String(res.j.success) !== 'true') throw new Error(res.j.message || 'Versturen mislukt');
        var voornaam = String(data.naam || '').trim().split(/\s+/)[0];
        document.getElementById('og-done-naam').textContent = voornaam ? ' ' + voornaam : '';
        document.getElementById('og-done-mail').textContent = 'Je ontvangt ook een bevestiging per e-mail op ' + data.email + '. Zie je die niet? Kijk dan even in je spammap.';
        form.reset();
        form.hidden = true;
        done.hidden = false;
        done.focus({ preventScroll: true });
        done.scrollIntoView({ behavior: 'smooth', block: 'center' });
      })
      .catch(function () {
        melding('Het versturen is niet gelukt. Probeer het later opnieuw of mail ons via ' + ONTVANGER + '.', false);
      })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  });
})();

