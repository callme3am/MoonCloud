// MoonCloud: эквалайзер, «Моя волна», темы и продолжение с места поверх soundcloud.com.
(() => {
  if (window.top !== window || window.__moon) return;
  if (!/(^|\.)soundcloud\.com$/.test(location.hostname)) return;

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const load = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem('wc_' + key)); return v === null ? fallback : v; } catch { return fallback; }
  };
  const save = (key, value) => {
    try { localStorage.setItem('wc_' + key, JSON.stringify(value)); return true; } catch { return false; }
  };
  async function until(fn, ms = 15000, step = 200) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(step)) { const v = fn(); if (v) return v; }
    return null;
  }

  // ================= Звук =================
  const FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const PRESETS = {
    'Ровно': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'Бас': [7, 6, 4, 2, 0, 0, 0, 0, 0, 0],
    'Глубокий бас': [10, 9, 5, 1, -1, -1, 0, 0, 1, 1],
    'Яркость': [0, 0, 0, 0, 0, 1, 3, 4, 6, 6],
    'Голос': [-4, -3, -1, 1, 3, 4, 4, 2, 0, -1],
    'Рок': [5, 3, 2, 0, -2, 0, 2, 4, 4, 3],
    'Поп': [-1, 1, 2, 3, 3, 2, 1, 1, 1, 0],
    'Электроника': [6, 5, 2, 0, -2, 0, 1, 2, 4, 5],
    'Хип-хоп': [6, 6, 3, 2, -1, 0, 1, 1, 2, 2],
    'Фонк': [9, 7, 3, 0, 0, 1, 2, 3, 3, 1],
    'Акустика': [2, 2, 2, 1, 1, 1, 2, 2, 3, 2],
    'Ночь': [-5, -4, -2, 0, 1, 2, 1, 0, -2, -3],
  };
  const eq = Object.assign({ on: true, preset: 'Ровно', gains: PRESETS['Ровно'].slice(), pre: 0, volume: 1 }, load('eq', {}));
  const chains = new Map(); // AudioContext -> цепочка
  let silent = false;       // тишина на время перемотки при продолжении
  const nativeConnect = AudioNode.prototype.connect;
  const nativeDisconnect = AudioNode.prototype.disconnect;
  const dbToGain = (d) => Math.pow(10, d / 20);

  function chainFor(ctx) {
    if (chains.has(ctx)) return chains.get(ctx);
    const input = ctx.createGain(), output = ctx.createGain();
    const bands = FREQS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.3;
      return b;
    });
    [...bands, output].reduce((a, b) => { nativeConnect.call(a, b); return b; });
    nativeConnect.call(output, ctx.destination);
    const chain = { ctx, input, bands, output, entry: null };
    chains.set(ctx, chain);
    applyEq();
    return chain;
  }
  function applyEq() {
    // Запас по уровню, чтобы усиленные полосы не хрипели
    const headroom = eq.on ? eq.pre - Math.max(0, ...eq.gains) * 0.8 : 0;
    const flat = !eq.on || eq.gains.every((g) => !g);
    for (const chain of chains.values()) {
      const { ctx, input, bands, output } = chain, t = ctx.currentTime;
      const entry = flat ? output : bands[0]; // ровный звук идёт мимо фильтров и не тратит процессор
      if (chain.entry !== entry) {
        if (chain.entry) nativeDisconnect.call(input);
        nativeConnect.call(input, entry);
        chain.entry = entry;
      }
      bands.forEach((b, i) => b.gain.setTargetAtTime(eq.on ? eq.gains[i] : 0, t, 0.02));
      output.gain.setTargetAtTime(silent ? 0 : dbToGain(headroom) * eq.volume, t, 0.02);
    }
    save('eq', eq);
  }
  function setSilent(v) { silent = v; applyEq(); }

  // Всё, что сайт выводит на динамики, сначала проходит через эквалайзер
  AudioNode.prototype.connect = function (target, ...rest) {
    if (target instanceof AudioDestinationNode && !(target.context instanceof OfflineAudioContext)) {
      nativeConnect.call(this, chainFor(target.context).input, ...rest);
      return target;
    }
    return nativeConnect.call(this, target, ...rest);
  };
  AudioNode.prototype.disconnect = function (target, ...rest) {
    if (target instanceof AudioDestinationNode && chains.has(target.context)) target = chains.get(target.context).input;
    return target === undefined ? nativeDisconnect.call(this) : nativeDisconnect.call(this, target, ...rest);
  };
  // Если сайт играет обычным <audio> без Web Audio, подключаем его сами
  const claimed = new WeakSet();
  const nativeSource = AudioContext.prototype.createMediaElementSource;
  AudioContext.prototype.createMediaElementSource = function (el) { claimed.add(el); return nativeSource.call(this, el); };
  let ownCtx = null;
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (!this.wcSeen) {
      this.wcSeen = true;
      this.addEventListener('playing', () => setTimeout(() => {
        const local = /^(blob:|https:\/\/([\w-]+\.)?soundcloud\.com\/)/.test(this.currentSrc) || this.srcObject;
        if (claimed.has(this) || !local) return; // чужой источник без CORS дал бы тишину
        ownCtx = ownCtx || new AudioContext();
        ownCtx.resume();
        ownCtx.createMediaElementSource(this).connect(ownCtx.destination);
      }, 600));
    }
    return nativePlay.call(this);
  };

  // ================= Реклама между треками =================
  // Список роликов сайт запрашивает отдельно от музыки. Если запрос не удался, он сразу включает следующий трек.
  // Управляется галочкой «Скрыть рекламу и лишние блоки».
  const isAdRequest = (url) => look.tidy && /^(https:)?\/\/[\w.-]+\.soundcloud\.com\/audio-ads([/?]|$)/.test(String(url));
  const nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    return nativeOpen.call(this, method, isAdRequest(url) ? 'blob:null/moon' : url, ...rest);
  };
  const nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    if (isAdRequest(input instanceof Request ? input.url : input)) return Promise.reject(new TypeError('Failed to fetch'));
    return nativeFetch.call(this, input, init);
  };

  // ================= Плеер сайта =================
  const pathOf = (href) => { try { return new URL(href, location.origin).pathname.replace(/\/$/, ''); } catch { return ''; } };
  function player() {
    const link = $('.playbackSoundBadge__titleLink');
    if (!link) return null;
    const bar = $('.playbackTimeline__progressWrapper');
    return {
      href: pathOf(link.getAttribute('href')),
      playing: !!$('.playControls__play.playing'),
      pos: bar ? +bar.getAttribute('aria-valuenow') || 0 : 0,
      dur: bar ? +bar.getAttribute('aria-valuemax') || 0 : 0,
    };
  }
  const press = (s) => { const b = $(s); if (b) b.click(); return !!b; };
  function pause() { if ($('.playControls__play.playing')) press('.playControls__play'); }
  function seek(sec) {
    const bar = $('.playbackTimeline__progressWrapper'), p = player();
    if (!bar || !p || !p.dur) return false;
    const r = bar.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, view: window, button: 0, clientX: r.left + r.width * Math.min(1, sec / p.dur), clientY: r.top + r.height / 2 };
    for (const type of ['mousemove', 'mousedown', 'mouseup', 'click']) bar.dispatchEvent(new MouseEvent(type, at));
    return true;
  }
  // Переход внутри сайта без перезагрузки: музыка не прерывается
  function go(path) {
    if (pathOf(location.href) === path) return;
    const a = document.createElement('a');
    a.href = path;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  const NO_PLAY = 'Трек не включился. Если SoundCloud просит войти, войдите в аккаунт';
  const HERO_PLAY = '.fullHero .sc-button-play, .soundTitle__playButton .sc-button-play, .sc-button-play.sc-button-xxlarge';
  const isTrack = (p) => /^\/[^/]+\/[^/]+$/.test(p) &&
    !/^\/(discover|you|search|charts|stream|feed|upload|settings|messages|notifications|pages|people|tags)\//.test(p) &&
    !/\/(sets|likes|tracks|albums|reposts|popular-tracks|followers|following|comments)$/.test(p);

  // ================= Моя волна =================
  // Берём станцию SoundCloud для текущего трека и играем то, что вы давно не слышали.
  const ROW = '.systemPlaylistTrackList__item, .trackList__item, .soundList__item';
  let wave = sessionStorage.getItem('wc_wave') === '1';
  let seedAfter = null;     // после этого трека волна переключится на его станцию
  let starting = false;
  let manualUntil = 0;      // пользователь только что нажал ▶ сам: ждём, что включится
  let waveCount = 0;
  let skips = 0;
  let heard = load('heard', []);   // последние треки
  let plays = load('plays', {});   // сколько раз дослушан
  function setWave(on, text) {
    wave = on;
    if (!on) seedAfter = null;
    sessionStorage.setItem('wc_wave', on ? '1' : '0');
    render();
    if (text) toast(text);
  }
  async function trackId(path) {
    try { const m = /soundcloud:\/\/sounds:(\d+)/.exec(await (await fetch(path)).text()); return m && m[1]; } catch { return null; }
  }
  const rowTrack = (row) => $$('a[href]', row).map((a) => pathOf(a.getAttribute('href'))).find(isTrack);
  async function playStation(seed) {
    if (starting) return;
    starting = true;
    seedAfter = null;
    try {
      pause();
      const id = await trackId(seed);
      if (!wave) return;
      const station = id ? '/discover/sets/track-stations:' + id : seed + '/recommended';
      go(station);
      const ready = await until(() => pathOf(location.href) === station && $$(ROW).filter(rowTrack).length > 1 && $$(ROW));
      if (!wave) return;
      const rows = (ready || []).map((el) => ({ button: $('.sc-button-play', el), track: rowTrack(el) }))
        .filter((r) => r.button && r.track && r.track !== seed);
      const artist = seed.split('/')[1];
      const fresh = rows.filter((r) => !heard.includes(r.track));
      const other = fresh.filter((r) => r.track.split('/')[1] !== artist);
      const pool = (other.length ? other : fresh.length ? fresh : rows).slice(0, 8);
      if (!pool.length) { setWave(false, 'Не удалось загрузить похожие треки'); return; }
      const pick = pool[Math.floor(Math.random() * pool.length)];
      pick.button.click();
      if (!await until(() => { const p = player(); return p && p.playing; }, 8000)) { setWave(false, NO_PLAY); return; }
      waveCount = 0;
      save('station', station);
      toast('Моя волна: играет похожее');
    } finally { starting = false; }
  }
  function toggleWave() {
    if (wave) { setWave(false, 'Моя волна выключена'); return; }
    const p = player(), here = pathOf(location.href);
    if (p && p.playing) {
      setWave(true, 'Моя волна: после этого трека пойдут похожие');
      seedAfter = p.href;
      return;
    }
    const favourite = Object.keys(plays).sort((a, b) => plays[b] - plays[a]).slice(0, 10);
    const seed = isTrack(here) ? here : p ? p.href : favourite[Math.floor(Math.random() * favourite.length)];
    if (!seed) { toast('Сначала включите или откройте любой трек'); return; }
    setWave(true, 'Собираю волну…');
    playStation(seed);
  }

  // ================= Наблюдение за плеером =================
  let reported = null; // последнее сообщённое программе состояние
  let track = null, listened = 0, lastTick = Date.now();
  setInterval(() => {
    const now = Date.now(), dt = (now - lastTick) / 1000;
    lastTick = now;
    const p = player();
    // Программа усыпляет страницу в трее, только если музыка точно не играет
    const busy = !!(p && p.playing) || starting || resuming;
    if (busy !== reported && window.chrome && chrome.webview) { reported = busy; chrome.webview.postMessage('playing:' + (busy ? 1 : 0)); }
    if (!p || starting || resuming || now < manualUntil) return;
    if (wave && seedAfter && (p.href !== seedAfter || (p.dur > 0 && p.pos >= p.dur - 1))) { playStation(seedAfter); return; }
    if (!track || track !== p.href) {
      const previous = track;
      track = p.href;
      listened = 0;
      if (wave && !seedAfter && previous) {
        waveCount++;
        if (heard.slice(-60).includes(track) && skips < 3) { skips++; press('.playControls__next'); return; }
        skips = 0;
        if (waveCount >= 15) seedAfter = track; // освежаем волну от того, что играет сейчас
      }
    }
    if (!p.playing) return;
    listened += Math.min(dt, 2);
    if (listened > 5 && heard[heard.length - 1] !== track) {
      heard = heard.filter((t) => t !== track).concat(track).slice(-300);
      save('heard', heard);
    }
    if (listened > 45 && listened - dt <= 45) { plays[track] = (plays[track] || 0) + 1; save('plays', plays); }
  }, 500);

  // ================= Продолжение с того же места =================
  const last = load('resume', null);
  let pending = !sessionStorage.getItem('wc_session') && last && last.pos > 5;
  let resuming = false;
  sessionStorage.setItem('wc_session', '1');
  setInterval(() => {
    const p = player();
    if (p && !pending && !resuming && !starting && p.pos > 0) save('resume', { href: p.href, pos: p.pos, wave });
  }, 2000);
  async function resume() {
    pending = false;
    resuming = true;
    setSilent(true);
    try {
      const p = player();
      if (p && p.href === last.href) press('.playControls__play');
      else {
        go(last.href);
        const button = await until(() => pathOf(location.href) === last.href && $(HERO_PLAY));
        if (!button) { toast('Не удалось продолжить трек'); return; }
        button.click();
      }
      const started = await until(() => { const c = player(); return c && c.href === last.href && c.playing && c.dur > 0 && c.pos > 0; });
      if (!started) { toast(NO_PLAY); return; }
      if (Math.abs(player().pos - last.pos) > 3) { seek(last.pos); await sleep(400); }
      if (last.wave) { setWave(true); seedAfter = last.href; }
    } finally { setSilent(false); resuming = false; }
  }
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !e.target.closest) return;
    const bar = e.target.closest('.playControls');
    if (bar) {
      if (pending && e.target.closest('.playControls__play:not(.playing)')) { e.preventDefault(); e.stopImmediatePropagation(); resume(); }
      return;
    }
    if (e.target.closest('.sc-button-play')) {
      pending = false;
      if (!wave || starting) return;
      const before = player(), inStation = pathOf(location.href) === load('station', '') && !seedAfter;
      manualUntil = Date.now() + 1200;
      setTimeout(() => {
        const p = player();
        if (wave && !inStation && p && (!before || p.href !== before.href)) setWave(false, 'Моя волна выключена: вы выбрали трек сами');
      }, 1000);
    }
  }, true);

  // ================= Внешний вид =================
  const THEMES = {
    'Стандарт': null,
    'Стекло': ['#16191d', '#22262b', '#35c9d3'],
    'Полночь': ['#0b1020', '#141b30', '#5b8cff'],
    'Слива': ['#150f1f', '#21182f', '#b07cff'],
    'Лес': ['#0c1512', '#14231d', '#38cf9b'],
    'Уголь': ['#0a0a0a', '#161616', '#f2f2f2'],
    'Вишня': ['#190e12', '#28161c', '#ff5277'],
    'Янтарь': ['#16120a', '#241d11', '#f7b733'],
  };
  const FONTS = { 'Как на сайте': '', 'Segoe UI': '"Segoe UI"', 'Bahnschrift': 'Bahnschrift', 'Georgia': 'Georgia', 'Consolas': 'Consolas' };
  const LOOK = { theme: 'Стандарт', accent: '', font: 'Как на сайте', zoom: 100, tidy: true, dim: 60 };
  // Движок пишет localStorage на диск с задержкой, и свежий выбор мог пропасть при выходе.
  // Поэтому вид хранит ещё и программа (look.json, подставляется при запуске); берём более новую копию.
  const hostLook = (() => { try { return JSON.parse(decodeURIComponent('%MOON_LOOK%')); } catch { return null; } })();
  const pageLook = load('look', {}) || {};
  const look = Object.assign({}, LOOK, hostLook && (hostLook.at || 0) >= (pageLook.at || 0) ? hostLook : pageLook);
  let picture = load('picture', '');
  const accent = () => look.accent || (THEMES[look.theme] || [])[2] || '#ff5500';
  // «Стекло»: гладкий тёмный фон, полупрозрачные поверхности со светлой кромкой и бликом сверху
  const BACKDROP = 'radial-gradient(120% 90% at 50% 0,#30353b,#15181b 75%)';
  const GLASS = 'linear-gradient(180deg,#ffffff26,#ffffff12 55%,#ffffff0d)';
  const RIM = 'inset 0 1px 1px #ffffff30,inset 0 0 0 1px #ffffff14,0 4px 16px #0000004d';
  function glassCss(a) {
    return `
      html{background:#15181b!important}
      html::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:${BACKDROP}}
      body,#app,#content,.l-container,.l-fluid-fixed,.l-main,.l-sidebar-right{background:transparent!important}
      .header{background:linear-gradient(180deg,#3a4047,#22262b)!important}
      .header{box-shadow:inset 0 -1px 0 #ffffff14,0 4px 20px #0005}
      .header__inner{background:transparent!important}
      .playControls__inner{background:linear-gradient(180deg,#434a52,#1e2226)!important;box-shadow:inset 0 1px 1px #ffffff24,0 -4px 20px #0005!important}
      .sc-button:not(.sc-button-play):not(.sc-button-nostyle),.header__link.sc-button,.skipControl,.shuffleControl,.repeatControl,.volume__button{
        background-color:transparent!important;background-image:${GLASS};border:0!important;border-radius:14px!important;box-shadow:${RIM}!important;color:#f1f4f6!important;transition:background-color .2s,box-shadow .2s}
      .sc-button:not(.sc-button-play):not(.sc-button-nostyle):hover{background-color:#ffffff1f!important}
      .sc-button.sc-button-selected:not(.sc-button-play){color:${a}!important;box-shadow:${RIM},0 0 16px ${a}40!important}
      .sc-button-play{background-image:linear-gradient(180deg,#ffffff3d,#ffffff00 80%)!important;box-shadow:inset 0 1px 1px #ffffff59,0 2px 18px ${a}40!important}
      .headerSearch__input,.commentForm__input,.commentForm__newComment,.textfield__input,input.sc-input{
        background:linear-gradient(180deg,#0006,#ffffff12)!important;border:0!important;border-radius:18px!important;box-shadow:inset 0 1px 5px #0006,inset 0 0 0 1px #ffffff1a!important;color:#f1f4f6!important}
      .dropdownMenu,.moreActions,.modal__modal,.volume__sliderWrapper,.queue,.headerMenu{
        background:linear-gradient(180deg,#3b4249f5,#1d2125f7)!important;border:0!important;border-radius:18px!important;box-shadow:${RIM},0 16px 40px #0008!important}
      .playbackTimeline__progressBackground,.volume__sliderBackground{background:#0007!important;box-shadow:inset 0 0 0 1px #ffffff1f}
      .playbackTimeline__progressBar,.volume__sliderProgress{box-shadow:0 0 8px ${a}}
      .waveform__layer canvas:not(.waveformCommentsNode){filter:hue-rotate(164deg)}
      .image__full,.sc-artwork{border-radius:14px}
      ::selection{background:${a}66}
      ::-webkit-scrollbar{width:12px}::-webkit-scrollbar-track{background:#15181b}
      ::-webkit-scrollbar-thumb{border-radius:8px;border:2px solid #15181b;background:linear-gradient(90deg,#6b747d,#3c434a)}`;
  }
  function siteCss() {
    const t = THEMES[look.theme], a = accent();
    // Строки списков за пределами экрана браузер не рисует, пока до них не долистали
    let css = '.systemPlaylistTrackList__item,.trackList__item{content-visibility:auto;contain-intrinsic-block-size:auto 48px}';
    if (t || look.accent) css += `
      .sc-button-play,.playbackTimeline__progressBar,.playbackTimeline__progressHandle,.volume__sliderProgress,.volume__sliderHandle{background-color:${a}!important;border-color:${a}!important}
      .sc-button-like.sc-button-selected,.playbackSoundBadge__like.sc-button-selected,.playbackTimeline__timePassed{color:${a}!important}`;
    if (t) css += `
      html,body,#app,#content,.l-container,.queue{background-color:${t[0]}!important}
      .header,.header__inner,.playControls__bg,.playControls__inner,.modal__modal,.dropdownMenu,.moreActions,.volume__sliderWrapper{background-color:${t[1]}!important}
      body{--background-surface-color:${t[0]};--surface-color:${t[0]}}`;
    if (look.theme === 'Стекло') css += glassCss(a);
    if (picture) css += `
      html{background:#121212!important}
      html::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:linear-gradient(rgba(0,0,0,${look.dim / 100}),rgba(0,0,0,${look.dim / 100})),url("${picture}") center/cover}
      body,#app,#content,.l-container{background:transparent!important}`;
    if (look.tidy) css += `.announcements,.l-product-banners,.mobileApps,a[href*="checkout.soundcloud.com"],[data-moon-hide]{display:none!important}`;
    if (FONTS[look.font]) css += `body,button,input,textarea,select{font-family:${FONTS[look.font]},sans-serif!important}`;
    return css;
  }
  let siteStyle = null;
  function applyLook(changed = true) {
    if (changed) look.at = Date.now();
    if (!siteStyle) siteStyle = document.createElement('style');
    if (!siteStyle.isConnected) document.documentElement.appendChild(siteStyle);
    siteStyle.textContent = siteCss();
    save('look', look);
    if (window.chrome && chrome.webview) {
      // Без изменений отправляем один раз: переносим вид, выбранный в прошлой версии
      if (changed || (!hostLook && location.hostname === 'soundcloud.com')) chrome.webview.postMessage('look:' + JSON.stringify(look));
      chrome.webview.postMessage('zoom:' + look.zoom); // масштабирует движок: CSS zoom ломает перемотку
      const bar = look.theme === 'Стекло' ? '#3a4047' : (THEMES[look.theme] || [])[1] || '#121212';
      chrome.webview.postMessage('theme:' + bar + ',' + accent()); // цвет заголовка окна и меню в трее
    }
  }
  // Лишние блоки: Artist Tools, «Artists you should follow», реклама приложения и Artist Pro
  const JUNK = /artist tools|artists you should follow|go mobile/i;
  function tidy() {
    for (const t of $$('.sidebarHeader__actualTitle, .sidebarModule iframe, .l-sidebar-right iframe')) {
      const module = t.closest('.sidebarModule') || (t.tagName === 'IFRAME' ? t : null);
      if (module && (JUNK.test(t.title || t.textContent) || /credit-tracker|artist-tools/.test(t.src || ''))) module.dataset.moonHide = '1';
    }
    for (const a of $$('.header a, .header button')) if (/artist (pro|studio)|for artists/i.test(a.textContent)) a.dataset.moonHide = '1';
  }
  // Сайт дорисовывает блоки на ходу: проверяем после изменений, но не чаще 5 раз в секунду
  let tidyTimer = 0;
  new MutationObserver(() => {
    if (look.tidy && !tidyTimer) tidyTimer = setTimeout(() => { tidyTimer = 0; tidy(); }, 200);
  }).observe(document, { childList: true, subtree: true });
  function choosePicture() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      if (!input.files[0]) return;
      try {
        const img = await createImageBitmap(input.files[0]);
        const k = Math.min(1, 1920 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = img.width * k; c.height = img.height * k;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', 0.8);
        if (!save('picture', url)) { toast('Картинка слишком большая'); return; }
        picture = url;
        applyLook();
      } catch { toast('Не удалось открыть картинку'); }
    };
    input.click();
  }

  // ================= Панели =================
  const UI_CSS = `
    :host{all:initial}
    *{box-sizing:border-box;font-family:"Segoe UI",sans-serif}
    [hidden]{display:none!important}
    .dock{position:fixed;left:14px;bottom:62px;z-index:99999;display:flex;padding:4px;gap:2px;border-radius:12px;background:#1b1b1df2;border:1px solid #ffffff1f;box-shadow:0 6px 20px #0007}
    button{border:0;border-radius:8px;padding:7px 12px;background:transparent;color:#eee;font-size:13px;cursor:pointer}
    button:hover{background:#ffffff1c}
    button.on{background:var(--a);color:var(--on)}
    button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--a);outline-offset:1px}
    .dock{user-select:none;touch-action:none;width:max-content;white-space:nowrap}
    .dock.right .fold{order:1}
    .dock.folded button:not(.fold){display:none}
    .dock.folded{opacity:.6;transition:opacity .2s}
    .dock.folded:hover,.dock.folded:focus-within{opacity:1}
    .fold{width:30px;padding:7px 0;display:grid;place-items:center}
    .fold::before,.fold::after{grid-area:1/1}
    .fold::after{content:"\\200b"} /* пустой текст: высота как у соседних кнопок */
    .fold::before{content:"";width:7px;height:7px;margin-left:3px;border:solid currentColor;border-width:0 0 2px 2px;transform:rotate(45deg)}
    .dock.folded:not(.right) .fold::before,.dock.right:not(.folded) .fold::before{margin-left:-3px;transform:rotate(225deg)}
    .dock.movable,.dock.movable *{cursor:grab}
    .dock.moving,.dock.moving *{cursor:grabbing}
    .panel{position:fixed;left:14px;bottom:114px;z-index:99999;width:min(460px,calc(100vw - 28px));max-height:calc(100vh - 190px);overflow:auto;padding:16px;border-radius:14px;background:#1b1b1df7;border:1px solid #ffffff1f;color:#eee;font-size:13px;box-shadow:0 10px 34px #0009}
    .second{align-items:center}
    button.switch{position:relative;width:44px;height:24px;margin:0 6px;padding:0;border-radius:12px;background-color:#ffffff24}
    button.switch.on{background-color:var(--a)}
    .switch::after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:linear-gradient(180deg,#fff,#ccd6db);box-shadow:0 1px 4px #0007;transition:transform .2s}
    .switch.on::after{transform:translateX(20px)}
    .top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;font-size:15px;font-weight:600}
    .chips{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:12px}
    .chips button,.line button{background:#ffffff12;padding:5px 10px;font-size:12px}
    .chips button.on{background:var(--a)}
    .bands{display:grid;grid-template-columns:repeat(10,1fr);text-align:center;font-size:11px;color:#aaa;margin-bottom:8px}
    .bands input{writing-mode:vertical-lr;direction:rtl;height:120px;width:20px;margin:6px auto;display:block}
    input{accent-color:var(--a)}
    .line{display:flex;align-items:center;gap:10px;margin-top:10px}
    .line>span:first-child{width:104px;flex:none;color:#bbb}
    .line input[type=range]{flex:1;min-width:0}
    .line output{width:48px;text-align:right}
    select{background:#2b2b2e;color:#eee;border:1px solid #ffffff2a;border-radius:7px;padding:5px 8px}
    :host(.glass) :is(.dock,.panel,.toast){background:linear-gradient(180deg,#434a52f2,#2a2f35f5 60%,#24292ef7);border-color:#ffffff1c;border-radius:22px;box-shadow:inset 0 1px 1px #ffffff2e,0 14px 40px #0008}
    :host(.glass) button{border-radius:14px;background:linear-gradient(180deg,#ffffff24,#ffffff12 55%,#ffffff0d);box-shadow:inset 0 1px 1px #ffffff2b,inset 0 0 0 1px #ffffff12,0 2px 10px #0003;transition:background-color .2s,box-shadow .2s}
    :host(.glass) button:hover{background-color:#ffffff24}
    :host(.glass) button.on{background:linear-gradient(180deg,#ffffff42,#ffffff00 80%),var(--a);box-shadow:inset 0 1px 1px #ffffff66,0 2px 16px color-mix(in srgb,var(--a) 45%,transparent)}
    :host(.glass) .dock{gap:6px;padding:6px}
    :host(.glass) input[type=range]{appearance:none;background:transparent}
    :host(.glass) input[type=range]::-webkit-slider-runnable-track{border-radius:9px;background:#0007;box-shadow:inset 0 1px 4px #0007,inset 0 0 0 1px #ffffff17}
    :host(.glass) .line input[type=range]::-webkit-slider-runnable-track{height:14px;background:linear-gradient(90deg,var(--a) var(--p),#0007 var(--p))}
    :host(.glass) .bands input[type=range]::-webkit-slider-runnable-track{width:12px;background:linear-gradient(0deg,var(--a) var(--p),#0007 var(--p))}
    :host(.glass) input[type=range]::-webkit-slider-thumb{appearance:none;width:20px;height:20px;border-radius:50%;background:linear-gradient(180deg,#fff,#ccd6db);box-shadow:0 2px 8px #0007}
    :host(.glass) .line input[type=range]::-webkit-slider-thumb{margin-top:-3px}
    :host(.glass) .bands input[type=range]::-webkit-slider-thumb{margin-inline-start:0;margin-block-start:-4px}
    .toast{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:100000;padding:10px 16px;border-radius:10px;background:#1b1b1dfa;border:1px solid #ffffff1f;color:#fff;font-size:13px;box-shadow:0 6px 20px #0008}`;
  let ui = null, toastTimer = 0;
  function el(tag, props = {}, ...children) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  }
  function range(label, min, max, step, get, set, format) {
    const out = el('output'), input = el('input', { type: 'range', min, max, step, ariaLabel: label });
    const sync = () => { input.value = get(); out.textContent = format(get()); };
    input.oninput = () => { set(+input.value); sync(); };
    return { node: el('div', { className: 'line' }, el('span', { textContent: label }), input, out), sync };
  }
  function buildUi() {
    const host = el('div');
    const root = host.attachShadow({ mode: 'open' });
    const syncs = [];
    const chips = (names, active, pick) => {
      const buttons = names.map((n) => el('button', { textContent: n, onclick: () => { pick(n); render(); } }));
      syncs.push(() => buttons.forEach((b, i) => b.classList.toggle('on', names[i] === active())));
      return el('div', { className: 'chips' }, ...buttons);
    };
    const slider = (...a) => { const r = range(...a); syncs.push(r.sync); return r.node; };
    const head = (title) => el('div', { className: 'top' }, el('span', { textContent: title }), el('button', { textContent: '✕', ariaLabel: 'Закрыть', onclick: () => open(null) }));

    const bands = FREQS.map((f, i) => {
      const value = el('span'), name = f < 1000 ? '' + f : f / 1000 + 'k';
      const input = el('input', { type: 'range', min: -12, max: 12, step: 1, ariaLabel: name + ' Гц' });
      input.oninput = () => { eq.gains[i] = +input.value; eq.preset = ''; eq.on = true; applyEq(); render(); };
      syncs.push(() => { input.value = eq.gains[i]; value.textContent = (eq.gains[i] > 0 ? '+' : '') + eq.gains[i]; });
      return el('div', {}, value, input, name);
    });
    const power = el('button', { onclick: () => { eq.on = !eq.on; applyEq(); render(); } });
    syncs.push(() => { power.textContent = eq.on ? 'Включён' : 'Выключен'; power.classList.toggle('on', eq.on); });
    const eqPanel = el('div', { className: 'panel', hidden: true }, head('Эквалайзер'),
      chips(Object.keys(PRESETS), () => eq.preset, (n) => { eq.preset = n; eq.gains = PRESETS[n].slice(); eq.on = true; applyEq(); }),
      el('div', { className: 'bands' }, ...bands),
      slider('Предусиление', -12, 6, 1, () => eq.pre, (v) => { eq.pre = v; applyEq(); }, (v) => (v > 0 ? '+' : '') + v + ' дБ'),
      slider('Громкость', 0, 100, 1, () => Math.round(eq.volume * 100), (v) => { eq.volume = v / 100; applyEq(); }, (v) => v + '%'),
      el('div', { className: 'line' }, power));

    const color = el('input', { type: 'color', ariaLabel: 'Цвет акцента', oninput: () => { look.accent = color.value; applyLook(); render(); } });
    const font = el('select', { ariaLabel: 'Шрифт', onchange: () => { look.font = font.value; applyLook(); } }, ...Object.keys(FONTS).map((n) => el('option', { textContent: n })));
    const clean = el('input', { type: 'checkbox', onchange: () => { look.tidy = clean.checked; applyLook(); tidy(); } });
    syncs.push(() => { color.value = accent(); font.value = look.font; clean.checked = look.tidy; });
    const lookPanel = el('div', { className: 'panel', hidden: true }, head('Внешний вид'),
      chips(Object.keys(THEMES), () => look.theme, (n) => { look.theme = n; look.accent = ''; applyLook(); }),
      el('div', { className: 'line' }, el('span', { textContent: 'Акцент' }), color, el('button', { textContent: 'Как в теме', onclick: () => { look.accent = ''; applyLook(); render(); } })),
      el('div', { className: 'line' }, el('span', { textContent: 'Шрифт' }), font),
      slider('Масштаб', 75, 125, 5, () => look.zoom, (v) => { look.zoom = v; applyLook(); }, (v) => v + '%'),
      el('div', { className: 'line' }, el('span', { textContent: 'Фон' }), el('button', { textContent: 'Выбрать картинку…', onclick: choosePicture }),
        el('button', { textContent: 'Убрать', onclick: () => { picture = ''; save('picture', ''); applyLook(); } })),
      slider('Затемнение', 0, 90, 5, () => look.dim, (v) => { look.dim = v; applyLook(); }, (v) => v + '%'),
      el('div', { className: 'line' }, el('label', {}, clean, ' Скрыть рекламу и лишние блоки')),
      el('div', { className: 'line' }, el('button', { textContent: 'Сбросить вид', onclick: () => { Object.assign(look, LOOK); applyLook(); render(); ui.resetDock(); } })));

    // Вторая плашка с тумблером, появляется по Alt+H рядом с основной.
    // Тумблер декоративный: переключается и запоминает положение, но ни на что не влияет.
    let switched = load('switch', false);
    const toggle = el('button', { className: 'switch', role: 'switch', ariaLabel: 'Тумблер', onclick: () => { switched = !switched; save('switch', switched); render(); } });
    const second = el('div', { className: 'dock second', hidden: true }, toggle); // при запуске всегда скрыта
    syncs.push(() => { toggle.classList.toggle('on', switched); toggle.ariaChecked = String(switched); });
    const toggleSecond = () => { second.hidden = !second.hidden; placeDock(); };

    const open = (panel) => {
      if (panel && folded) fold(false);
      for (const p of [eqPanel, lookPanel]) p.hidden = p !== panel || !p.hidden;
      placeDock();
      render();
    };
    const waveButton = el('button', { textContent: 'Моя волна', title: 'Ctrl+Alt+W', onclick: toggleWave });
    const eqButton = el('button', { textContent: 'Эквалайзер', title: 'Ctrl+Alt+E', onclick: () => open(eqPanel) });
    const lookButton = el('button', { textContent: 'Вид', onclick: () => open(lookPanel) });
    syncs.push(() => {
      waveButton.classList.toggle('on', wave);
      eqButton.classList.toggle('on', !eqPanel.hidden);
      lookButton.classList.toggle('on', !lookPanel.hidden);
      const a = accent(), n = parseInt(a.slice(1), 16);
      const light = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140;
      host.style.setProperty('--a', a);
      host.className = look.theme === 'Стекло' ? 'glass' : '';
      host.style.setProperty('--on', light ? '#111' : '#fff');
    });
    // Стрелка сворачивает плашку. Она стоит у внешнего края, а плашка привязана к этому же краю,
    // поэтому при сворачивании стрелка остаётся под курсором.
    let folded = load('folded', false);
    const foldButton = el('button', { className: 'fold', onclick: () => fold(!folded) });
    function fold(on) {
      folded = on;
      save('folded', on);
      if (on) for (const p of [eqPanel, lookPanel]) p.hidden = true;
      render();
      placeDock();
    }
    syncs.push(() => {
      dock.classList.toggle('folded', folded);
      foldButton.classList.toggle('on', folded && wave); // свёрнутая плашка показывает, что волна включена
      foldButton.title = (folded ? 'Показать' : 'Скрыть') + ' кнопки (Ctrl+Alt+H)';
      foldButton.ariaLabel = foldButton.title;
    });
    // Ctrl + ЛКМ перетаскивает плашку. Храним отступ от ближайшего бокового края и высоту в долях окна.
    const dock = el('div', { className: 'dock', title: 'Ctrl + ЛКМ — переместить' }, foldButton, waveButton, eqButton, lookButton);
    let spot = load('dock', null), grab = null, dragged = false;
    const clamp = (v, max) => Math.min(Math.max(v, 0), Math.max(max, 0));
    function anchor(left, y, right) {
      const free = document.documentElement.clientWidth - dock.offsetWidth;
      if (right === undefined) right = left > free / 2;
      return { right, off: Math.max(0, right ? free - left : left), y };
    }
    function placeDock() {
      const width = document.documentElement.clientWidth, free = width - dock.offsetWidth;
      if (spot && 'x' in spot) spot = anchor(spot.x * Math.max(free, 0), spot.y); // место из прошлой версии
      dock.classList.toggle('right', !!spot && spot.right);
      if (spot) {
        const off = clamp(spot.off, free) + 'px';
        dock.style.left = spot.right ? 'auto' : off;
        dock.style.right = spot.right ? off : 'auto';
        dock.style.top = spot.y * Math.max(innerHeight - dock.offsetHeight, 0) + 'px';
        dock.style.bottom = 'auto';
      } else dock.style.left = dock.style.right = dock.style.top = dock.style.bottom = '';
      const r = dock.getBoundingClientRect(), above = r.top > innerHeight - r.bottom;
      second.style.height = r.height + 'px';
      second.style.top = r.top + 'px';
      second.style.bottom = 'auto';
      second.style.left = (spot && spot.right ? r.left - second.offsetWidth - 8 : r.right + 8) + 'px'; // с той стороны, где больше места
      for (const p of [eqPanel, lookPanel]) {
        p.style.left = Math.max(14, Math.min(r.left, innerWidth - p.offsetWidth - 14)) + 'px';
        p.style.top = above ? 'auto' : r.bottom + 8 + 'px';
        p.style.bottom = above ? innerHeight - r.top + 8 + 'px' : 'auto';
        p.style.maxHeight = (above ? r.top : innerHeight - r.bottom) - 22 + 'px';
      }
    }
    dock.addEventListener('pointerdown', (e) => {
      dragged = false;
      if (!e.ctrlKey || e.button !== 0) return;
      e.preventDefault();
      const r = dock.getBoundingClientRect();
      grab = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      dragged = true;
      dock.setPointerCapture(e.pointerId);
      dock.classList.add('moving');
    }, true);
    dock.addEventListener('pointermove', (e) => {
      if (!grab) return;
      if (!(e.buttons & 1)) { drop(); return; } // кнопку отпустили за пределами окна
      const w = document.documentElement.clientWidth - dock.offsetWidth, h = innerHeight - dock.offsetHeight;
      const right = dock.classList.contains('right'); // сторона меняется, только когда плашку отпустили
      spot = anchor(clamp(e.clientX - grab.dx, w), h > 0 ? clamp(e.clientY - grab.dy, h) / h : 0, right);
      placeDock();
    });
    const drop = () => {
      if (!grab) return;
      grab = null;
      dock.classList.remove('moving');
      if (spot) spot = anchor(dock.getBoundingClientRect().left, spot.y);
      placeDock();
      save('dock', spot);
    };
    dock.addEventListener('pointerup', drop);
    dock.addEventListener('pointercancel', drop);
    dock.addEventListener('lostpointercapture', drop);
    dock.addEventListener('mousedown', (e) => { if (e.ctrlKey) e.preventDefault(); }, true); // без выделения текста
    dock.addEventListener('dragstart', (e) => e.preventDefault());
    dock.addEventListener('click', (e) => { if (dragged) { e.preventDefault(); e.stopImmediatePropagation(); } }, true); // после переноса кнопка не нажимается
    window.addEventListener('resize', placeDock);
    for (const type of ['keydown', 'keyup', 'mousemove']) window.addEventListener(type, (e) => dock.classList.toggle('movable', e.ctrlKey), true);
    const toastBox = el('div', { className: 'toast', hidden: true, role: 'status' });
    root.append(el('style', { textContent: UI_CSS }), dock, second, eqPanel, lookPanel, toastBox);
    root.addEventListener('input', paintSliders);
    ui = { host, syncs, placeDock, resetDock: () => { spot = null; save('dock', null); fold(false); }, toggleDock: () => fold(!folded), toastBox, toggleEq: () => open(eqPanel), toggleSecond };
    document.documentElement.appendChild(host);
    render();
    placeDock();
  }
  // Alt+H показывает и прячет вторую плашку. Подписываемся до скриптов сайта, чтобы он не перехватил клавиши.
  window.addEventListener('keydown', (e) => {
    if (!ui || e.code !== 'KeyH' || !e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return; // code не зависит от раскладки
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) ui.toggleSecond();
  }, true);
  function render() { if (ui) { ui.syncs.forEach((f) => f()); paintSliders(); } }
  // Заполненная часть ползунков в теме «Стекло»
  function paintSliders() {
    for (const i of $$('input[type=range]', ui.host.shadowRoot)) i.style.setProperty('--p', (100 * (i.value - i.min)) / (i.max - i.min) + '%');
  }
  function toast(text) {
    if (!ui) return;
    ui.toastBox.textContent = text;
    ui.toastBox.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { ui.toastBox.hidden = true; }, 3500);
  }

  // ================= Команды из трея и горячих клавиш =================
  function volume(delta) {
    eq.volume = Math.min(1, Math.max(0, Math.round((eq.volume + delta) * 20) / 20));
    applyEq();
    render();
    toast('Громкость ' + Math.round(eq.volume * 100) + '%');
  }
  const COMMANDS = {
    play_pause: () => (pending ? resume() : press('.playControls__play')),
    next: () => press('.playControls__next'),
    previous: () => press('.playControls__prev'),
    like: async () => {
      if (!press('.playbackSoundBadge__like')) return;
      await sleep(400);
      toast($('.playbackSoundBadge__like.sc-button-selected') ? '♥ Лайк поставлен' : 'Лайк снят');
    },
    volume_up: () => volume(0.05),
    volume_down: () => volume(-0.05),
    my_wave: toggleWave,
    equalizer: () => ui && ui.toggleEq(),
    toggle_dock: () => ui && ui.toggleDock(),
  };
  window.__moon = { command: (name) => { if (COMMANDS[name]) COMMANDS[name](); }, state: () => ({ chains: chains.size, wave, seedAfter, pending: !!pending, player: player() }) };

  function boot() {
    applyLook(false);
    buildUi();
    if (pending) setTimeout(() => pending && toast('Нажмите ▶, чтобы продолжить с того же места'), 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
