/* Dětská videa: jen povolené kanály, vzhled jako YouTube, přehrávač bez cesty ven. */
(function () {
  "use strict";

  const CFG = Object.assign(
    { apiKey: "", channels: [], hideShorts: true, videosPerPage: 50, cacheHours: 6, title: "Videa" },
    window.KIDS_CONFIG || {}
  );
  // Nastavení uložené rodičem přímo v tomto zařízení má přednost před config.js.
  const SETTINGS_KEY = "kids:settings", PIN_KEY = "kids:pin";
  const DEFAULT_CHANNELS = CFG.channels.slice();
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (saved && Array.isArray(saved.channels)) CFG.channels = saved.channels;
    if (saved && typeof saved.hideShorts === "boolean") CFG.hideShorts = saved.hideShorts;
  } catch (_) {}
  const API = "https://www.googleapis.com/youtube/v3/";
  const CACHE_VER = "2";
  const $ = (id) => document.getElementById(id);

  const state = {
    channels: [],
    byId: {},
    current: "all",
    allowedIds: new Set(),
    player: null,
    playerReady: null,
    playing: null,
    timer: null,
    uiTimer: null,
    startTimer: null,
    homeScroll: 0,
  };

  // ---------- pomocné ----------
  function setStatus(text) { $("status").textContent = text || ""; }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function img(src, cls) {
    const i = el("img", cls);
    i.alt = ""; i.loading = "lazy"; i.referrerPolicy = "no-referrer";
    if (src) i.src = src;
    return i;
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const ss = String(s).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }

  function isoDur(iso) {
    const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || "");
    if (!m) return 0;
    return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
  }

  function fmtViews(n) {
    if (n == null) return "";
    n = +n;
    const nf = (x) => x.toLocaleString("cs-CZ", { maximumFractionDigits: x < 10 ? 1 : 0 });
    if (n >= 1e9) return nf(n / 1e9) + " mld. zhlédnutí";
    if (n >= 1e6) return nf(n / 1e6) + " mil. zhlédnutí";
    if (n >= 1e3) return nf(n / 1e3) + " tis. zhlédnutí";
    return n + " zhlédnutí";
  }

  function fmtAgo(iso) {
    if (!iso) return "";
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    const units = [
      [31536000, "rokem", "lety"], [2592000, "měsícem", "měsíci"], [604800, "týdnem", "týdny"],
      [86400, "dnem", "dny"], [3600, "hodinou", "hodinami"], [60, "minutou", "minutami"],
    ];
    for (const [sec, one, many] of units) {
      const n = Math.floor(s / sec);
      if (n >= 1) return n === 1 ? `před ${one}` : `před ${n} ${many}`;
    }
    return "právě teď";
  }

  function cacheGet(key) {
    try {
      const raw = localStorage.getItem("kv" + CACHE_VER + ":" + key);
      if (!raw) return null;
      const { t, v } = JSON.parse(raw);
      if (Date.now() - t > CFG.cacheHours * 3600e3) return null;
      return v;
    } catch (_) { return null; }
  }
  function cacheSet(key, v) {
    try { localStorage.setItem("kv" + CACHE_VER + ":" + key, JSON.stringify({ t: Date.now(), v })); } catch (_) {}
  }

  async function api(path, params) {
    const q = new URLSearchParams(Object.assign({ key: CFG.apiKey }, params));
    const res = await fetch(API + path + "?" + q.toString());
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((body.error && body.error.message) || "HTTP " + res.status);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  // ---------- data ----------
  async function resolveChannel(entry) {
    entry = String(entry).trim();
    const cacheKey = "ch:" + entry + ":" + (CFG.hideShorts ? 1 : 0);
    const cached = cacheGet(cacheKey);
    if (cached) return cached;

    const params = { part: "snippet,contentDetails" };
    if (/^UC[\w-]{22}$/.test(entry)) params.id = entry;
    else params.forHandle = entry.startsWith("@") ? entry : "@" + entry;

    const data = await api("channels", params);
    const item = data.items && data.items[0];
    if (!item) throw new Error("Kanál nenalezen: " + entry);

    const id = item.id, sn = item.snippet;
    const ch = {
      id,
      title: sn.title,
      thumb: (sn.thumbnails.medium || sn.thumbnails.default).url,
      // UULF… = jen běžná videa (bez Shorts a živých vysílání), neoficiální → záloha UU…
      playlists: CFG.hideShorts ? ["UULF" + id.slice(2), item.contentDetails.relatedPlaylists.uploads]
                                : [item.contentDetails.relatedPlaylists.uploads],
    };
    cacheSet(cacheKey, ch);
    return ch;
  }

  async function addDetails(vids) {
    for (let i = 0; i < vids.length; i += 50) {
      const chunk = vids.slice(i, i + 50);
      try {
        const data = await api("videos", { part: "contentDetails,statistics,status", id: chunk.map((v) => v.id).join(",") });
        const map = {};
        (data.items || []).forEach((it) => { map[it.id] = it; });
        chunk.forEach((v) => {
          const it = map[v.id];
          if (!it) { v.bad = true; return; }
          v.dur = isoDur(it.contentDetails.duration);
          v.views = it.statistics && it.statistics.viewCount;
          if (it.status && it.status.embeddable === false) v.bad = true;
        });
      } catch (_) { /* detaily jsou jen kosmetika */ }
    }
    return vids.filter((v) => !v.bad);
  }

  async function loadVideos(ch, more) {
    if (ch.loaded && !more) return;
    const cacheKey = "pl:" + ch.id + ":" + (CFG.hideShorts ? 1 : 0);
    if (!more) {
      const cached = cacheGet(cacheKey);
      if (cached) {
        Object.assign(ch, cached, { loaded: true });
        ch.videos.forEach((v) => { state.allowedIds.add(v.id); state.byId[v.id] = v; });
        return;
      }
    }
    while (ch.playlists.length) {
      try {
        const params = { part: "snippet,status,contentDetails", playlistId: ch.playlists[0], maxResults: Math.min(50, CFG.videosPerPage || 50) };
        if (more && ch.nextPage) params.pageToken = ch.nextPage;
        const data = await api("playlistItems", params);
        let vids = (data.items || [])
          .filter((it) => it.status && it.status.privacyStatus === "public")
          .map((it) => {
            const s = it.snippet, th = s.thumbnails || {};
            return {
              id: s.resourceId.videoId,
              title: s.title,
              thumb: (th.maxres || th.standard || th.high || th.medium || th.default || {}).url,
              date: (it.contentDetails && it.contentDetails.videoPublishedAt) || s.publishedAt,
              channelId: ch.id,
            };
          });
        vids = await addDetails(vids);
        ch.videos = more ? (ch.videos || []).concat(vids) : vids;
        ch.nextPage = data.nextPageToken || null;
        ch.loaded = true;
        ch.videos.forEach((v) => { state.allowedIds.add(v.id); state.byId[v.id] = v; });
        if (!more) cacheSet(cacheKey, { videos: ch.videos, nextPage: ch.nextPage, playlists: ch.playlists });
        return;
      } catch (e) {
        if (e.status === 404 && ch.playlists.length > 1) { ch.playlists.shift(); continue; }
        throw e;
      }
    }
  }

  const chanOf = (v) => state.channels.find((c) => c.id === v.channelId) || {};

  // ---------- domů ----------
  function renderChips() {
    const nav = $("chips");
    nav.textContent = "";
    const mk = (id, label, thumb) => {
      const b = el("button", "chip" + (state.current === id ? " active" : ""));
      b.type = "button";
      if (thumb) b.append(img(thumb));
      b.append(el("span", null, label));
      b.addEventListener("click", () => selectChannel(id));
      return b;
    };
    if (state.channels.length > 1) nav.append(mk("all", "Vše"));
    state.channels.forEach((c) => nav.append(mk(c.id, c.title, c.thumb)));
  }

  function thumbBox(v) {
    const t = el("div", "thumb");
    t.append(img(v.thumb));
    if (v.dur) t.append(el("span", "dur", fmtTime(v.dur)));
    return t;
  }

  function subLine(v, withChannel) {
    const parts = [];
    if (withChannel) parts.push(chanOf(v).title);
    const stats = [fmtViews(v.views), fmtAgo(v.date)].filter(Boolean).join(" • ");
    if (stats) parts.push(stats);
    return parts;
  }

  function card(v) {
    const b = el("button", "card");
    b.type = "button";
    const below = el("div", "below");
    const av = img(chanOf(v).thumb, "av");
    const txt = el("div", "txt");
    txt.append(el("h3", "vt", v.title));
    subLine(v, true).forEach((line) => txt.append(el("div", "sub", line)));
    below.append(av, txt);
    b.append(thumbBox(v), below);
    b.addEventListener("click", () => openVideo(v));
    return b;
  }

  function compactCard(v) {
    const b = el("button", "compact");
    b.type = "button";
    const txt = el("div", "txt");
    txt.append(el("h3", "vt", v.title));
    subLine(v, true).forEach((line) => txt.append(el("div", "sub", line)));
    b.append(thumbBox(v), txt);
    b.addEventListener("click", () => openVideo(v));
    return b;
  }

  function allVideos() {
    return state.channels.flatMap((c) => c.videos || []).sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  function currentList() {
    if (state.current === "all") return allVideos();
    const ch = state.channels.find((c) => c.id === state.current);
    return (ch && ch.videos) || [];
  }

  function renderFeed() {
    const feed = $("feed");
    feed.textContent = "";
    const list = currentList();
    list.forEach((v) => feed.append(card(v)));
    const ch = state.channels.find((c) => c.id === state.current);
    $("more").classList.toggle("hidden", !(ch && ch.nextPage));
    setStatus(list.length ? "" : "Tady zatím nic není.");
  }

  function selectChannel(id) {
    state.current = id;
    renderChips();
    renderFeed();
    window.scrollTo(0, 0);
  }

  function goHome() {
    if (!$("watch").classList.contains("hidden")) closePlayer();
    window.scrollTo(0, state.homeScroll);
  }

  // ---------- přehrávač ----------
  function loadYTApi() {
    if (state.playerReady) return state.playerReady;
    state.playerReady = new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = resolve;
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      document.head.append(s);
    });
    return state.playerReady;
  }

  function upNextFor(v) {
    const ch = chanOf(v);
    const own = (ch.videos || []);
    const idx = own.findIndex((x) => x.id === v.id);
    // nejdřív další videa ze stejného kanálu, pak zbytek
    const sameCh = idx >= 0 ? own.slice(idx + 1).concat(own.slice(0, idx)) : own.filter((x) => x.id !== v.id);
    const others = allVideos().filter((x) => x.channelId !== v.channelId);
    return sameCh.slice(0, 12).concat(others.slice(0, 12));
  }

  function renderWatchMeta(v) {
    const ch = chanOf(v);
    $("vTitle").textContent = v.title;
    $("vInfo").textContent = [fmtViews(v.views), fmtAgo(v.date)].filter(Boolean).join(" • ");
    $("vAvatar").src = ch.thumb || "";
    $("vChanName").textContent = ch.title || "";
    const up = $("upnext");
    up.textContent = "";
    upNextFor(v).forEach((x) => up.append(compactCard(x)));
  }

  async function openVideo(v) {
    if (!state.allowedIds.has(v.id)) return; // jen videa z povolených kanálů
    if ($("watch").classList.contains("hidden")) state.homeScroll = window.scrollY;
    state.playing = v;
    $("home").classList.add("hidden");
    $("watch").classList.remove("hidden");
    $("backBtn").classList.remove("hidden");
    $("endscreen").classList.add("hidden");
    setPlaying(false);
    renderWatchMeta(v);
    window.scrollTo(0, 0);
    tickReset();
    await loadYTApi();

    if (!state.player) {
      state.player = new YT.Player("yt", {
        videoId: v.id,
        playerVars: {
          autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3,
          playsinline: 1, rel: 0, cc_load_policy: 0, origin: location.origin,
        },
        events: {
          onReady: (e) => { e.target.playVideo(); ensureStarted(); },
          onStateChange: onState,
          onError: onError,
        },
      });
    } else {
      state.player.loadVideoById(v.id);
      ensureStarted();
    }
    clearInterval(state.timer);
    state.timer = setInterval(tick, 250);
  }

  function closePlayer() {
    clearInterval(state.timer);
    clearTimeout(state.startTimer);
    exitFs();
    if (state.player && state.player.stopVideo) state.player.stopVideo();
    $("stage").classList.remove("passthrough", "playing", "show-ui");
    $("watch").classList.add("hidden");
    $("home").classList.remove("hidden");
    $("backBtn").classList.add("hidden");
    state.playing = null;
  }

  function ensureStarted() {
    clearTimeout(state.startTimer);
    state.startTimer = setTimeout(() => {
      const p = state.player;
      if (!p || !p.getPlayerState) return;
      const st = p.getPlayerState();
      if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) {
        $("stage").classList.add("passthrough");
      }
    }, 1500);
  }

  function setPlaying(playing) {
    const st = $("stage");
    if (playing) { clearTimeout(state.startTimer); st.classList.remove("passthrough"); }
    st.classList.toggle("playing", playing);
  }

  function onState(e) {
    const S = YT.PlayerState;
    if (e.data === S.PLAYING) { setPlaying(true); $("endscreen").classList.add("hidden"); flashUi(); }
    else if (e.data === S.ENDED) { setPlaying(false); exitFs(); showEndscreen(); }
    else if (e.data === S.PAUSED || e.data === S.CUED) setPlaying(false);
  }

  function onError() {
    setPlaying(false);
    showEndscreen("Tohle video tady nejde pustit. Vyber jiné:");
  }

  function showEndscreen(msg) {
    const v = state.playing;
    $("endTitle").textContent = msg || "Další videa";
    const grid = $("endGrid");
    grid.textContent = "";
    (v ? upNextFor(v) : []).slice(0, 8).forEach((x) => {
      const b = el("button", "card");
      b.type = "button";
      const below = el("div", "below");
      const txt = el("div", "txt");
      txt.append(el("h3", "vt", x.title));
      below.append(txt);
      b.append(thumbBox(x), below);
      b.addEventListener("click", () => openVideo(x));
      grid.append(b);
    });
    $("endscreen").classList.remove("hidden");
  }

  function togglePlay() {
    const p = state.player;
    if (!p || !p.getPlayerState) return;
    if (p.getPlayerState() === YT.PlayerState.PLAYING) p.pauseVideo();
    else { p.playVideo(); ensureStarted(); }
    flashUi();
  }

  // klepnutí do videa: první ukáže ovládání, druhé (když je vidět) pauzne
  function onStageTap() {
    const st = $("stage");
    if (st.classList.contains("playing") && !st.classList.contains("show-ui")) flashUi();
    else togglePlay();
  }

  function flashUi() {
    const st = $("stage");
    st.classList.add("show-ui");
    clearTimeout(state.uiTimer);
    state.uiTimer = setTimeout(() => st.classList.remove("show-ui"), 3000);
  }

  function tickReset() {
    $("tCur").textContent = "0:00";
    $("tDur").textContent = state.playing && state.playing.dur ? fmtTime(state.playing.dur) : "0:00";
    $("barFill").style.width = "0";
  }

  function tick() {
    const p = state.player;
    if (!p || !p.getDuration) return;
    const d = p.getDuration() || 0, c = p.getCurrentTime() || 0;
    $("tCur").textContent = fmtTime(c);
    if (d) $("tDur").textContent = fmtTime(d);
    $("barFill").style.width = d ? (100 * c / d) + "%" : "0";
  }

  function seekFromEvent(ev) {
    const p = state.player;
    if (!p || !p.getDuration) return;
    const r = $("bar").getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    p.seekTo(frac * p.getDuration(), true);
    $("barFill").style.width = (frac * 100) + "%";
    flashUi();
  }

  // ---------- celá obrazovka ----------
  function enterFs() {
    document.body.classList.add("fs");
    const t = document.documentElement;
    try {
      if (t.requestFullscreen) t.requestFullscreen().catch(() => {});
      else if (t.webkitRequestFullscreen) t.webkitRequestFullscreen();
    } catch (_) {}
    try { screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape").catch(() => {}); } catch (_) {}
  }
  function exitFs() {
    document.body.classList.remove("fs");
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (_) {}
  }
  function toggleFs() { document.body.classList.contains("fs") ? exitFs() : enterFs(); flashUi(); }
  function onFsChange() {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) document.body.classList.remove("fs");
  }

  // ---------- rodičovské nastavení ----------
  const parent = { mode: "check", pin: "", first: "", list: [], longTimer: null, longFired: false };

  async function sha(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("kids-pin:" + text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // Otevření: podržet logo 2 s, nebo 5× rychle klepnout na logo.
  function setupLongPress() {
    const logo = $("logo");
    let taps = 0, tapTimer = null;
    const start = () => {
      parent.longFired = false;
      clearTimeout(parent.longTimer);
      parent.longTimer = setTimeout(() => { parent.longFired = true; openParent(); }, 2000);
    };
    const cancel = () => clearTimeout(parent.longTimer);
    if ("ontouchstart" in window) {
      logo.addEventListener("touchstart", start, { passive: true });
      logo.addEventListener("touchend", cancel);
    } else {
      logo.addEventListener("pointerdown", start);
      logo.addEventListener("pointerup", cancel);
    }
    logo.addEventListener("click", () => {
      taps++;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => { taps = 0; }, 1500);
      if (taps >= 5) { taps = 0; cancel(); parent.longFired = true; openParent(); }
    });
  }

  function openParent() {
    $("parent").classList.remove("hidden");
    $("setView").classList.add("hidden");
    $("pinView").classList.remove("hidden");
    startPin(localStorage.getItem(PIN_KEY) ? "check" : "new");
  }
  function closeParent() { $("parent").classList.add("hidden"); }

  function startPin(mode) {
    parent.mode = mode; parent.pin = "";
    $("pinView").classList.remove("hidden");
    $("setView").classList.add("hidden");
    $("pinHint").textContent = mode === "check" ? "Zadejte PIN"
      : mode === "new" ? "Zvolte nový čtyřmístný PIN" : "Zadejte nový PIN ještě jednou";
    drawDots();
  }

  function drawDots() {
    $("pinDots").querySelectorAll("i").forEach((d, i) => d.classList.toggle("on", i < parent.pin.length));
  }

  function pinFail(msg) {
    const d = $("pinDots");
    d.classList.remove("shake"); void d.offsetWidth; d.classList.add("shake");
    parent.pin = ""; drawDots();
    if (msg) $("pinHint").textContent = msg;
  }

  async function pinComplete() {
    const pin = parent.pin;
    if (parent.mode === "check") {
      if ((await sha(pin)) === localStorage.getItem(PIN_KEY)) openSettings();
      else pinFail("Špatný PIN, zkuste znovu");
    } else if (parent.mode === "new") {
      parent.first = pin; startPin("confirm");
    } else {
      if (pin === parent.first) { localStorage.setItem(PIN_KEY, await sha(pin)); openSettings(); }
      else { startPin("new"); pinFail("PINy se neshodují, zvolte znovu"); }
    }
  }

  function buildPinPad() {
    const pad = $("pinPad");
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].forEach((k) => {
      const b = el("button", null, k);
      b.type = "button";
      if (!k) b.style.visibility = "hidden";
      b.addEventListener("click", () => {
        if (k === "⌫") parent.pin = parent.pin.slice(0, -1);
        else if (parent.pin.length < 4) parent.pin += k;
        drawDots();
        if (parent.pin.length === 4) setTimeout(pinComplete, 120);
      });
      pad.append(b);
    });
  }

  function openSettings() {
    $("pinView").classList.add("hidden");
    $("setView").classList.remove("hidden");
    parent.list = CFG.channels.slice();
    $("optShorts").checked = !!CFG.hideShorts;
    $("addInput").value = "";
    $("results").textContent = "";
    renderSetList();
  }

  function chRow(info, btnLabel, onBtn) {
    const r = el("div", "chrow");
    r.append(img(info.thumb));
    const nm = el("div", "nm");
    nm.append(el("div", null, info.title || info.entry));
    if (info.note) nm.append(el("small", null, info.note));
    r.append(nm);
    const b = el("button", "pill", btnLabel);
    b.type = "button";
    b.addEventListener("click", () => onBtn(b));
    r.append(b);
    return r;
  }

  async function renderSetList() {
    const box = $("setList");
    box.textContent = "";
    if (!parent.list.length) { box.append(el("p", "hint", "Zatím žádný kanál. Přidejte ho hledáním nahoře.")); return; }
    for (const entry of parent.list) {
      const known = state.channels.find((c) => c.id === entry);
      let info = known ? { title: known.title, thumb: known.thumb } : { title: entry };
      const row = chRow(info, "Odebrat", () => {
        parent.list = parent.list.filter((x) => x !== entry);
        renderSetList();
      });
      box.append(row);
      if (!known) {
        resolveChannel(entry).then((c) => {
          row.querySelector("img").src = c.thumb;
          row.querySelector(".nm div").textContent = c.title;
        }).catch(() => { row.querySelector(".nm div").textContent = entry + " (nenalezen)"; });
      }
    }
  }

  function parseChannelInput(q) {
    q = q.trim();
    let m = /youtube\.com\/channel\/(UC[\w-]{22})/i.exec(q);
    if (m) return m[1];
    m = /youtube\.com\/(@[\w.\-]+)/i.exec(q);
    if (m) return m[1];
    if (/^UC[\w-]{22}$/.test(q) || /^@[\w.\-]+$/.test(q)) return q;
    return null;
  }

  async function searchChannels() {
    const q = $("addInput").value.trim();
    const box = $("results");
    box.textContent = "";
    if (!q) return;
    box.append(el("p", "hint", "Hledám…"));
    let found = [];
    try {
      const direct = parseChannelInput(q);
      if (direct) {
        const c = await resolveChannel(direct);
        found = [{ id: c.id, title: c.title, thumb: c.thumb }];
      } else {
        const data = await api("search", { part: "snippet", type: "channel", q, maxResults: 8 });
        found = (data.items || []).map((it) => ({
          id: it.snippet.channelId,
          title: it.snippet.channelTitle || it.snippet.title,
          thumb: ((it.snippet.thumbnails || {}).default || {}).url,
          note: it.snippet.description ? it.snippet.description.slice(0, 80) : "",
        }));
      }
    } catch (e) {
      box.textContent = "";
      box.append(el("p", "hint", "Nenašel jsem: " + e.message));
      return;
    }
    box.textContent = "";
    if (!found.length) { box.append(el("p", "hint", "Nic nenalezeno.")); return; }
    found.forEach((c) => {
      const already = parent.list.includes(c.id);
      box.append(chRow(c, already ? "Přidáno" : "Přidat", (b) => {
        if (parent.list.includes(c.id)) return;
        parent.list.push(c.id);
        b.textContent = "Přidáno";
        renderSetList();
      }));
    });
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ channels: parent.list, hideShorts: $("optShorts").checked }));
    location.reload();
  }

  function setupParent() {
    buildPinPad();
    setupLongPress();
    $("pinCancel").addEventListener("click", closeParent);
    $("setClose").addEventListener("click", saveSettings);
    $("addBtn").addEventListener("click", searchChannels);
    $("addInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); searchChannels(); } });
    $("setReset").addEventListener("click", () => {
      parent.list = DEFAULT_CHANNELS.slice();
      renderSetList();
    });
    $("setPin").addEventListener("click", () => startPin("new"));
  }

  // ---------- start ----------
  async function init() {
    document.title = CFG.title;
    $("appTitle").textContent = CFG.title;

    $("shield").addEventListener("click", onStageTap);
    document.querySelectorAll(".guard").forEach((g) => g.addEventListener("click", onStageTap));
    $("centerBtn").addEventListener("click", (e) => { e.stopPropagation(); togglePlay(); });
    $("fsBtn").addEventListener("click", (e) => { e.stopPropagation(); toggleFs(); });
    $("bar").addEventListener("pointerdown", (e) => { e.stopPropagation(); seekFromEvent(e); });
    $("backBtn").addEventListener("click", goHome);
    $("logo").addEventListener("click", () => { if (!parent.longFired) goHome(); parent.longFired = false; });
    setupParent();
    $("vChannel").addEventListener("click", () => {
      const v = state.playing;
      if (!v) return;
      closePlayer();
      selectChannel(v.channelId);
    });
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    $("moreBtn").addEventListener("click", async () => {
      const ch = state.channels.find((c) => c.id === state.current);
      if (!ch) return;
      $("moreBtn").disabled = true;
      try { await loadVideos(ch, true); renderFeed(); }
      catch (e) { setStatus("Nepodařilo se načíst další videa."); }
      finally { $("moreBtn").disabled = false; }
    });
    document.addEventListener("contextmenu", (e) => e.preventDefault());

    if (!CFG.apiKey || CFG.apiKey.startsWith("SEM_")) { setStatus("Chybí API klíč v souboru config.js."); return; }
    if (!CFG.channels.length) { setStatus("V config.js není žádný kanál."); return; }

    setStatus("Načítám…");
    const errors = [];
    const resolved = await Promise.all(
      CFG.channels.map((c) => resolveChannel(c).catch((e) => { errors.push(c + ": " + e.message); return null; }))
    );
    state.channels = resolved.filter(Boolean);
    await Promise.all(
      state.channels.map((ch) => loadVideos(ch).catch((e) => { errors.push(ch.title + ": " + e.message); }))
    );
    state.current = state.channels.length > 1 ? "all" : (state.channels[0] || {}).id || "all";
    renderChips();
    renderFeed();
    if (errors.length) setStatus(($("status").textContent ? $("status").textContent + "\n" : "") + "Problém: " + errors.join("; "));
  }

  init();
})();
