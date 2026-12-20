/* Dětské YouTube: jen povolené kanály, záložky Domů / Shorts / Hudba, přehrávač bez cesty ven. */
(function () {
  "use strict";

  const CFG = Object.assign(
    { apiKey: "", channels: [], shorts: [], music: [], blockedVideos: [], hideShorts: true,
      videosPerPage: 50, cacheHours: 6, title: "YouTube" },
    window.KIDS_CONFIG || {}
  );
  const SECTIONS = ["videa", "shorts", "hudba"];
  const DEFAULTS = { videa: CFG.channels.slice(), shorts: CFG.shorts.slice(), hudba: CFG.music.slice() };

  // Nastavení uložené rodičem v tomto zařízení má přednost před config.js.
  const SETTINGS_KEY = "kids:settings", PIN_KEY = "kids:pin";
  const TOKEN_KEY = "kids:ghtoken", PROFILES_CACHE = "kids:profiles";
  const REPO = CFG.syncRepo || "petrhonzik-cell/detska-videa", PROFILES_FILE = "profiles.json";
  const state0 = { preset: null };
  const lists = { videa: DEFAULTS.videa.slice(), shorts: DEFAULTS.shorts.slice(), hudba: DEFAULTS.hudba.slice() };
  let profiles = Object.assign({}, CFG.presets || {});
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (saved) {
      if (Array.isArray(saved.channels)) lists.videa = saved.channels; // starší formát
      if (saved.sections) SECTIONS.forEach((k) => { if (Array.isArray(saved.sections[k])) lists[k] = saved.sections[k]; });
      if (typeof saved.hideShorts === "boolean") CFG.hideShorts = saved.hideShorts;
    }
  } catch (_) {}

  // Sady Syn/Dcera jsou v repozitáři (profiles.json): rodič je upraví ze svého telefonu
  // a děti je dostanou při dalším spuštění appky.
  async function fetchProfiles() {
    const tries = [
      () => fetch(`https://api.github.com/repos/${REPO}/contents/${PROFILES_FILE}?t=${Date.now()}`,
        { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" }),
      () => fetch(`https://raw.githubusercontent.com/${REPO}/main/${PROFILES_FILE}?t=${Date.now()}`, { cache: "no-store" }),
      () => fetch(`${PROFILES_FILE}?t=${Date.now()}`, { cache: "no-store" }),
    ];
    for (const t of tries) {
      try {
        const r = await t();
        if (!r.ok) continue;
        const j = await r.json();
        if (j && typeof j === "object" && Object.keys(j).length) {
          try { localStorage.setItem(PROFILES_CACHE, JSON.stringify(j)); } catch (_) {}
          return j;
        }
      } catch (_) {}
    }
    try { const j = JSON.parse(localStorage.getItem(PROFILES_CACHE) || "null"); if (j) return j; } catch (_) {}
    return Object.assign({}, CFG.presets || {});
  }

  function applyProfile() {
    const name = saved && (saved.profile || saved.preset);
    const pr = name && profiles[name];
    if (pr) SECTIONS.forEach((k) => { lists[k] = (pr[k] || []).slice(); });
    state0.preset = pr ? name : null;
  }

  function b64utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  async function pushProfiles(newProfiles) {
    const tok = localStorage.getItem(TOKEN_KEY);
    if (!tok) throw new Error("chybí token");
    const url = `https://api.github.com/repos/${REPO}/contents/${PROFILES_FILE}`;
    const h = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
    let sha;
    const g = await fetch(url + "?t=" + Date.now(), { headers: h, cache: "no-store" });
    if (g.ok) sha = (await g.json()).sha;
    else if (g.status !== 404) throw new Error("GitHub " + g.status + (g.status === 401 ? " (neplatný token)" : ""));
    const body = { message: "Úprava kanálů z appky", content: b64utf8(JSON.stringify(newProfiles, null, 2) + "\n") };
    if (sha) body.sha = sha;
    const r = await fetch(url, { method: "PUT", headers: h, body: JSON.stringify(body) });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error("GitHub " + r.status + (e.message ? ": " + e.message : ""));
    }
  }
  const blocked = new Set(CFG.blockedVideos || []);

  const API = "https://www.googleapis.com/youtube/v3/";
  const CACHE_VER = "3";
  const $ = (id) => document.getElementById(id);

  const state = {
    tab: "videa",
    sec: {},
    allowed: new Set(),
    player: null, playerReady: null,
    playing: null,
    shortsList: [], shortsIdx: 0,
    timer: null, uiTimer: null, startTimer: null,
    homeScroll: {},
    upnext: [],
  };
  SECTIONS.forEach((k) => { state.sec[k] = { sources: [], current: "all", loaded: false, loading: null, errors: [] }; });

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
    const units = [[31536000, "rokem", "lety"], [2592000, "měsícem", "měsíci"], [604800, "týdnem", "týdny"],
      [86400, "dnem", "dny"], [3600, "hodinou", "hodinami"], [60, "minutou", "minutami"]];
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
    const val = JSON.stringify({ t: Date.now(), v });
    try { localStorage.setItem("kv" + CACHE_VER + ":" + key, val); }
    catch (_) { // plná paměť: smazat starou mezipaměť a zkusit znovu
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("kv")).forEach((k) => localStorage.removeItem(k));
        localStorage.setItem("kv" + CACHE_VER + ":" + key, val);
      } catch (_) {}
    }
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
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- nově přidané kanály ----------
  // Kdy byl kanál přidán: sdíleně v profiles.json (_added), u vlastních seznamů v zařízení.
  const ADDED_KEY = "kids:added", NEW_DAYS = 14;
  function localAdded() { try { return JSON.parse(localStorage.getItem(ADDED_KEY) || "{}"); } catch (_) { return {}; } }
  function addedAt(entry) { return (profiles._added || {})[entry] || localAdded()[entry] || null; }
  function isNew(entry) {
    const d = addedAt(entry);
    return !!d && Date.now() - Date.parse(d) < NEW_DAYS * 864e5;
  }
  // doplní datum přidání u položek, které ve starém seznamu nebyly; staré záznamy (>60 dní) zahodí
  function markAdded(map, oldLists, newLists) {
    const out = {}, now = new Date().toISOString().slice(0, 10);
    Object.entries(map || {}).forEach(([k, d]) => { if (Date.now() - Date.parse(d) < 60 * 864e5) out[k] = d; });
    const before = new Set(SECTIONS.flatMap((k) => (oldLists || {})[k] || []));
    SECTIONS.forEach((k) => (newLists[k] || []).forEach((e) => { if (!before.has(e) && !out[e]) out[e] = now; }));
    return out;
  }

  // ---------- zdroje (kanály a playlisty) ----------
  function parseEntry(entry) {
    const [raw, label] = String(entry).split("|");
    return { raw: raw.trim(), label: label ? label.trim() : "" };
  }
  const isPlaylist = (id) => /^(PL|OL|FL)[\w-]{10,}$/.test(id);

  async function channelInfo(raw) {
    const cacheKey = "ch:" + raw;
    const cached = cacheGet(cacheKey);
    if (cached) return cached;
    const params = { part: "snippet,contentDetails" };
    if (/^UC[\w-]{22}$/.test(raw)) params.id = raw;
    else params.forHandle = raw.startsWith("@") ? raw : "@" + raw;
    const data = await api("channels", params);
    const it = data.items && data.items[0];
    if (!it) throw new Error("Kanál nenalezen: " + raw);
    const info = {
      id: it.id, title: it.snippet.title,
      thumb: (it.snippet.thumbnails.medium || it.snippet.thumbnails.default).url,
      uploads: it.contentDetails.relatedPlaylists.uploads,
    };
    cacheSet(cacheKey, info);
    return info;
  }

  async function playlistInfo(id) {
    const cacheKey = "pli:" + id;
    const cached = cacheGet(cacheKey);
    if (cached) return cached;
    const data = await api("playlists", { part: "snippet", id });
    const it = data.items && data.items[0];
    if (!it) throw new Error("Playlist nenalezen: " + id);
    let chThumb = "";
    try { chThumb = (await channelInfo(it.snippet.channelId)).thumb; } catch (_) {}
    const th = it.snippet.thumbnails || {};
    const info = { id, title: it.snippet.title, channelTitle: it.snippet.channelTitle, thumb: chThumb || (th.medium || th.default || {}).url };
    cacheSet(cacheKey, info);
    return info;
  }

  async function resolveSource(entry, sec) {
    const { raw, label } = parseEntry(entry);
    if (isPlaylist(raw)) {
      const p = await playlistInfo(raw);
      return { key: raw, entry, sec, title: label || p.channelTitle || p.title, thumb: p.thumb, playlists: [raw], isPl: true };
    }
    const c = await channelInfo(raw);
    const tail = c.id.slice(2);
    let playlists;
    if (sec === "shorts") playlists = ["UUSH" + tail];
    else if (sec === "hudba" || CFG.hideShorts) playlists = ["UULF" + tail, c.uploads];
    else playlists = [c.uploads];
    return { key: c.id, entry, sec, title: label || c.title, thumb: c.thumb, playlists };
  }

  async function addDetails(vids) {
    for (let i = 0; i < vids.length; i += 50) {
      const chunk = vids.slice(i, i + 50);
      try {
        const data = await api("videos", { part: "contentDetails,statistics,status,snippet", id: chunk.map((v) => v.id).join(",") });
        const map = {};
        (data.items || []).forEach((it) => { map[it.id] = it; });
        chunk.forEach((v) => {
          const it = map[v.id];
          if (!it) { v.bad = true; return; }
          v.dur = isoDur(it.contentDetails.duration);
          v.views = it.statistics && it.statistics.viewCount;
          v.owner = it.snippet && it.snippet.channelTitle;
          if (it.status && it.status.embeddable === false) v.bad = true;
          if (it.snippet && it.snippet.liveBroadcastContent && it.snippet.liveBroadcastContent !== "none") v.bad = true;
        });
      } catch (_) {}
    }
    return vids.filter((v) => !v.bad).map((v) => { delete v.bad; return v; });
  }

  function registerVideos(src) {
    src.videos = (src.videos || []).filter((v) => !blocked.has(v.id));
    src.videos.forEach((v) => { v.src = src; state.allowed.add(v.id); });
  }

  async function loadVideos(src, more) {
    const cacheKey = "pl:" + src.sec + ":" + src.key + ":" + (CFG.hideShorts ? 1 : 0);
    if (!more) {
      const cached = cacheGet(cacheKey);
      if (cached) { src.videos = cached.videos; src.nextPage = cached.nextPage; src.playlists = cached.playlists; registerVideos(src); return; }
    }
    while (src.playlists.length) {
      try {
        const params = { part: "snippet,status,contentDetails", playlistId: src.playlists[0], maxResults: Math.min(50, CFG.videosPerPage || 50) };
        if (more && src.nextPage) params.pageToken = src.nextPage;
        const data = await api("playlistItems", params);
        let vids = (data.items || [])
          .filter((it) => it.status && it.status.privacyStatus === "public")
          .map((it) => {
            const s = it.snippet, th = s.thumbnails || {};
            return {
              id: s.resourceId.videoId, title: s.title,
              thumb: (th.maxres || th.standard || th.high || th.medium || th.default || {}).url,
              date: (it.contentDetails && it.contentDetails.videoPublishedAt) || s.publishedAt,
            };
          });
        vids = await addDetails(vids);
        src.videos = more ? (src.videos || []).concat(vids) : vids;
        src.nextPage = data.nextPageToken || null;
        registerVideos(src);
        if (!more) {
          cacheSet(cacheKey, {
            videos: src.videos.map((v) => ({ id: v.id, title: v.title, thumb: v.thumb, date: v.date, dur: v.dur, views: v.views, owner: v.owner })),
            nextPage: src.nextPage, playlists: src.playlists,
          });
        }
        return;
      } catch (e) {
        if (e.status === 404 && src.playlists.length > 1) { src.playlists.shift(); continue; }
        if (e.status === 404) { src.videos = []; return; } // např. kanál bez Shorts
        throw e;
      }
    }
  }

  function loadSection(sec) {
    const S = state.sec[sec];
    if (S.loading) return S.loading;
    S.loading = (async () => {
      const errors = [];
      let entries = lists[sec];
      // Shorts berou i kanály z Videí (jejich krátká videa), playlisty ne
      if (sec === "shorts") entries = entries.concat(lists.videa.filter((e) => !isPlaylist(parseEntry(e).raw)));
      const res = await Promise.all(entries.map((e) =>
        resolveSource(e, sec).catch((err) => { if (lists[sec].includes(e)) errors.push(parseEntry(e).raw + ": " + err.message); return null; })));
      const seen = new Set();
      S.sources = res.filter((s) => s && !seen.has(s.key) && seen.add(s.key));
      await Promise.all(S.sources.map((s) => loadVideos(s).catch((err) => { s.videos = []; errors.push(s.title + ": " + err.message); })));
      if (sec === "shorts") S.sources = S.sources.filter((s) => (s.videos || []).length);
      S.loaded = true;
      S.errors = errors;
    })();
    return S.loading;
  }

  // ---------- seznamy ----------
  function allVideos(sec) { return state.sec[sec].sources.flatMap((s) => s.videos || []); }
  function feedList(sec) {
    const S = state.sec[sec];
    if (S.current !== "all") {
      const s = S.sources.find((x) => x.key === S.current);
      return (s && s.videos) || [];
    }
    // „Vše“: střídat kanály (od každého nejnovější), ať je hned vidět každý kanál
    // a velké kanály, které nahrávají denně, nepřeválcují ostatní.
    // Nově přidané kanály (posledních 14 dní) jdou první a mají v každém kole 3 videa.
    ensureMix(S);
    const per = S.mixOrder.map((s) => ({
      n: isNew(s.entry) ? 3 : 1,
      v: (s.videos || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    }));
    const out = [];
    while (per.some((p) => p.v.length)) per.forEach((p) => out.push(...p.v.splice(0, p.n)));
    return out;
  }
  function ensureMix(S) {
    if (!S.mixOrder || S.mixOrder.length !== S.sources.length) {
      const fresh = S.sources.filter((s) => isNew(s.entry))
        .sort((a, b) => (addedAt(a.entry) < addedAt(b.entry) ? 1 : -1));
      S.mixOrder = fresh.concat(shuffle(S.sources.filter((s) => !isNew(s.entry))));
    }
    return S.mixOrder;
  }

  // ---------- vykreslení ----------
  function subLines(v) {
    const owner = v.src && v.src.isPl ? (v.owner || v.src.title) : (v.src && v.src.title);
    const stats = [fmtViews(v.views), fmtAgo(v.date)].filter(Boolean).join(" • ");
    return [owner, stats].filter(Boolean);
  }
  function thumbBox(v) {
    const t = el("div", "thumb");
    t.append(img(v.thumb));
    if (v.dur) t.append(el("span", "dur", fmtTime(v.dur)));
    return t;
  }
  function card(v) {
    const b = el("button", "card");
    b.type = "button";
    const below = el("div", "below");
    const txt = el("div", "txt");
    txt.append(el("h3", "vt", v.title));
    subLines(v).forEach((l) => txt.append(el("div", "sub", l)));
    below.append(img(v.src && v.src.thumb, "av"), txt);
    b.append(thumbBox(v), below);
    b.addEventListener("click", () => openVideo(v));
    return b;
  }
  function compactCard(v) {
    const b = el("button", "compact");
    b.type = "button";
    const txt = el("div", "txt");
    txt.append(el("h3", "vt", v.title));
    subLines(v).forEach((l) => txt.append(el("div", "sub", l)));
    b.append(thumbBox(v), txt);
    b.addEventListener("click", () => openVideo(v));
    return b;
  }

  function renderChips() {
    const nav = $("chips");
    nav.textContent = "";
    const S = state.sec[state.tab];
    const mk = (key, label, thumb) => {
      const b = el("button", "chip" + (S.current === key ? " active" : ""));
      b.type = "button";
      if (thumb) b.append(img(thumb));
      b.append(el("span", null, label));
      b.addEventListener("click", () => { S.current = key; renderChips(); renderFeed(); window.scrollTo(0, 0); });
      return b;
    };
    if (S.sources.length > 1) nav.append(mk("all", "Vše"));
    const order = ensureMix(S).filter((s) => isNew(s.entry));
    order.concat(S.sources.filter((s) => !order.includes(s))).forEach((s) => nav.append(mk(s.key, s.title, s.thumb)));
  }

  function renderFeed() {
    const feed = $("feed");
    feed.textContent = "";
    const sec = state.tab;
    const S = state.sec[sec];
    const list = feedList(sec);
    list.forEach((v) => feed.append(card(v)));
    const s = S.sources.find((x) => x.key === S.current);
    $("more").classList.toggle("hidden", !(s && s.nextPage));
    let msg = list.length ? "" : (S.loaded ? "Tady zatím nic není." : "Načítám…");
    if (S.errors.length) msg += (msg ? "\n" : "") + "Problém: " + S.errors.join("; ");
    setStatus(msg);
  }

  // ---------- záložky ----------
  function renderTabs() {
    const visible = SECTIONS.filter((k) => lists[k].length);
    document.querySelectorAll("#tabs button").forEach((b) => {
      b.classList.toggle("hidden", !lists[b.dataset.tab].length);
      b.classList.toggle("active", b.dataset.tab === state.tab);
    });
    $("tabs").classList.toggle("hidden", visible.length < 2);
    document.body.classList.toggle("has-tabs", visible.length >= 2);
  }

  async function switchTab(sec) {
    if (!$("watch").classList.contains("hidden")) closePlayer(true);
    if (state.tab !== "shorts") state.homeScroll[state.tab] = window.scrollY;
    state.tab = sec;
    renderTabs();
    if (sec === "shorts") {
      $("home").classList.add("hidden");
      document.body.classList.add("shorts-mode");
      $("watch").classList.remove("hidden");
      $("sTitle").textContent = "Načítám…"; $("sChan").textContent = ""; $("sAvatar").removeAttribute("src");
      await loadSection("shorts");
      if (state.tab === "shorts") openShorts();
      return;
    }
    $("home").classList.remove("hidden");
    renderChips();
    renderFeed();
    window.scrollTo(0, state.homeScroll[sec] || 0);
    if (!state.sec[sec].loaded) {
      await loadSection(sec);
      if (state.tab === sec && $("watch").classList.contains("hidden")) { renderChips(); renderFeed(); }
    }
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

  async function playId(id) {
    await loadYTApi();
    if (!state.player) {
      state.player = new YT.Player("yt", {
        videoId: id,
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3,
          playsinline: 1, rel: 0, cc_load_policy: 0, origin: location.origin },
        events: { onReady: (e) => { e.target.playVideo(); ensureStarted(); }, onStateChange: onState, onError: onError },
      });
    } else {
      state.player.loadVideoById(id);
      ensureStarted();
    }
    clearInterval(state.timer);
    state.timer = setInterval(tick, 250);
  }

  function upNextFor(v) {
    const sec = v.src.sec;
    const own = v.src.videos || [];
    const idx = own.findIndex((x) => x.id === v.id);
    const same = idx >= 0 ? own.slice(idx + 1).concat(own.slice(0, idx)) : own.filter((x) => x.id !== v.id);
    const others = feedList(sec).filter((x) => x.src !== v.src);
    if (sec === "hudba") return shuffle(same.slice(0, 15).concat(others.slice(0, 30))).slice(0, 30);
    return same.slice(0, 12).concat(others.slice(0, 12));
  }

  function renderWatchMeta(v) {
    $("vTitle").textContent = v.title;
    $("vInfo").textContent = [fmtViews(v.views), fmtAgo(v.date)].filter(Boolean).join(" • ");
    $("vAvatar").src = v.src.thumb || "";
    $("vChanName").textContent = v.src.title || "";
    const up = $("upnext");
    up.textContent = "";
    state.upnext = upNextFor(v);
    state.upnext.forEach((x) => up.append(compactCard(x)));
  }

  function showWatch() {
    $("home").classList.add("hidden");
    $("watch").classList.remove("hidden");
    $("endscreen").classList.add("hidden");
    $("stage").classList.remove("playing", "show-ui");
  }

  async function openVideo(v) {
    if (!state.allowed.has(v.id) || blocked.has(v.id)) return;
    if ($("watch").classList.contains("hidden")) state.homeScroll[state.tab] = window.scrollY;
    document.body.classList.remove("shorts-mode");
    $("backBtn").classList.remove("hidden");
    state.playing = v;
    showWatch();
    renderWatchMeta(v);
    window.scrollTo(0, 0);
    tickReset();
    await playId(v.id);
  }

  function closePlayer(silent) {
    clearInterval(state.timer);
    clearTimeout(state.startTimer);
    exitFs();
    if (state.player && state.player.stopVideo) try { state.player.stopVideo(); } catch (_) {}
    $("stage").classList.remove("passthrough", "playing", "show-ui");
    $("watch").classList.add("hidden");
    $("backBtn").classList.add("hidden");
    document.body.classList.remove("shorts-mode");
    state.playing = null;
    if (!silent) {
      $("home").classList.remove("hidden");
      window.scrollTo(0, state.homeScroll[state.tab] || 0);
    }
  }

  function ensureStarted() {
    clearTimeout(state.startTimer);
    state.startTimer = setTimeout(() => {
      const p = state.player;
      if (!p || !p.getPlayerState) return;
      const st = p.getPlayerState();
      if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) $("stage").classList.add("passthrough");
    }, 1500);
  }

  function setPlaying(playing) {
    const st = $("stage");
    if (playing) { clearTimeout(state.startTimer); st.classList.remove("passthrough"); }
    st.classList.toggle("playing", playing);
  }

  function onState(e) {
    const S = YT.PlayerState;
    if (e.data === S.PLAYING) { setPlaying(true); $("endscreen").classList.add("hidden"); if (!isShorts()) flashUi(); }
    else if (e.data === S.ENDED) {
      if (isShorts()) { state.player.seekTo(0, true); state.player.playVideo(); return; } // Shorts se opakují
      if (state.playing && state.playing.src.sec === "hudba" && state.upnext.length) { openVideo(state.upnext[0]); return; } // hudba hraje dál
      setPlaying(false); exitFs(); showEndscreen();
    }
    else if (e.data === S.PAUSED || e.data === S.CUED) setPlaying(false);
  }

  function onError() {
    setPlaying(false);
    if (isShorts()) { setTimeout(() => shortsGo(1), 400); return; }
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
    if (!isShorts()) flashUi();
  }

  function onStageTap() {
    if (state.swiped) { state.swiped = false; return; }
    if (isShorts()) { togglePlay(); return; }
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

  // ---------- Shorts ----------
  const isShorts = () => document.body.classList.contains("shorts-mode");

  function openShorts() {
    // náhodně, ale nově přidané kanály začínají a v každém kole dávají 2 videa
    const per = state.sec.shorts.sources.map((s) => ({ n: isNew(s.entry) ? 2 : 1, v: shuffle((s.videos || []).slice(0, 40)) }));
    const list = [];
    while (per.some((p) => p.v.length)) {
      const round = shuffle(per.filter((p) => p.v.length));
      round.sort((a, b) => b.n - a.n);
      if (list.length) shuffle(round);
      round.forEach((p) => list.push(...p.v.splice(0, p.n)));
    }
    state.shortsList = list;
    state.shortsIdx = 0;
    if (!list.length) {
      document.body.classList.remove("shorts-mode");
      $("watch").classList.add("hidden");
      $("home").classList.remove("hidden");
      $("chips").textContent = ""; $("feed").textContent = ""; $("more").classList.add("hidden");
      setStatus("Žádné Shorts. Přidejte kanály v rodičovském nastavení.");
      return;
    }
    document.body.classList.add("shorts-mode");
    showWatch();
    $("backBtn").classList.add("hidden");
    playShort();
  }

  function playShort() {
    const v = state.shortsList[state.shortsIdx];
    if (!v) return;
    state.playing = v;
    $("sAvatar").src = v.src.thumb || "";
    $("sChan").textContent = v.src.title || "";
    $("sTitle").textContent = v.title;
    $("stage").classList.remove("playing");
    playId(v.id);
  }

  function shortsGo(dir) {
    const n = state.shortsList.length;
    if (!n) return;
    state.shortsIdx = (state.shortsIdx + dir + n) % n;
    const st = $("stage");
    st.classList.remove("slide-up", "slide-down"); void st.offsetWidth;
    st.classList.add(dir > 0 ? "slide-up" : "slide-down");
    playShort();
  }

  function setupSwipe() {
    const area = $("stage");
    let y0 = null, t0 = 0;
    area.addEventListener("touchstart", (e) => { if (!isShorts()) return; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
    area.addEventListener("touchmove", (e) => { if (isShorts()) e.preventDefault(); }, { passive: false });
    area.addEventListener("touchend", (e) => {
      if (!isShorts() || y0 == null) return;
      const dy = e.changedTouches[0].clientY - y0;
      y0 = null;
      if (Math.abs(dy) > 50 && Date.now() - t0 < 800) {
        state.swiped = true;
        shortsGo(dy < 0 ? 1 : -1);
        setTimeout(() => { state.swiped = false; }, 400);
      }
    });
    let wheelLock = 0;
    area.addEventListener("wheel", (e) => {
      if (!isShorts() || Date.now() < wheelLock || Math.abs(e.deltaY) < 30) return;
      wheelLock = Date.now() + 700;
      shortsGo(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
    $("sUp").addEventListener("click", (e) => { e.stopPropagation(); shortsGo(-1); });
    $("sDown").addEventListener("click", (e) => { e.stopPropagation(); shortsGo(1); });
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
  const parent = { preset: null, mode: "check", pin: "", first: "", sec: "videa", lists: null, longTimer: null, longFired: false };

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
    if (state.player && state.player.pauseVideo) try { state.player.pauseVideo(); } catch (_) {}
    $("parent").classList.remove("hidden");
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
    } else if (pin === parent.first) {
      localStorage.setItem(PIN_KEY, await sha(pin)); openSettings();
    } else { startPin("new"); pinFail("PINy se neshodují, zvolte znovu"); }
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
    if (!parent.lists) { parent.lists = { videa: lists.videa.slice(), shorts: lists.shorts.slice(), hudba: lists.hudba.slice() }; parent.preset = state0.preset; }
    $("optShorts").checked = !!CFG.hideShorts;
    selectSetSec(state.tab);
  }

  function selectSetSec(sec) {
    parent.sec = sec;
    document.querySelectorAll("#setTabs button").forEach((b) => b.classList.toggle("active", b.dataset.sec === sec));
    $("addInput").value = "";
    $("results").textContent = "";
    $("addInput").placeholder = sec === "hudba" ? "Interpret, kanál nebo odkaz na playlist" : "Název kanálu, @handle nebo odkaz";
    renderSetList();
  }

  function chRow(info, btnLabel, onBtn) {
    const r = el("div", "chrow");
    r.append(img(info.thumb));
    const nm = el("div", "nm");
    nm.append(el("div", null, info.title || ""));
    nm.append(el("small", null, info.note || ""));
    r.append(nm);
    const b = el("button", "pill", btnLabel);
    b.type = "button";
    b.addEventListener("click", () => onBtn(b));
    r.append(b);
    return r;
  }

  function renderSetList() {
    document.querySelectorAll("#presets button").forEach((b) => b.classList.toggle("primary", b.dataset.preset === (parent.preset || "")));
    $("editHint").textContent = parent.preset
      ? "Upravujete sadu " + parent.preset + ". Platí pro všechna zařízení s touto sadou."
      : "Upravujete seznam jen pro toto zařízení.";
    const box = $("setList");
    box.textContent = "";
    const list = parent.lists[parent.sec];
    if (!list.length) { box.append(el("p", "hint", "Zatím nic. Záložka se dětem nezobrazí, dokud sem něco nepřidáte.")); return; }
    list.forEach((entry) => {
      const { raw, label } = parseEntry(entry);
      const row = chRow({ title: label || raw, note: isPlaylist(raw) ? "playlist" : "" }, "Odebrat", () => {
        parent.lists[parent.sec] = parent.lists[parent.sec].filter((x) => x !== entry);
        renderSetList();
      });
      box.append(row);
      (isPlaylist(raw) ? playlistInfo(raw).then((p) => ({ thumb: p.thumb, title: label || p.channelTitle, note: "playlist: " + p.title }))
                       : channelInfo(raw).then((c) => ({ thumb: c.thumb, title: label || c.title, note: "" })))
        .then((i) => {
          row.querySelector("img").src = i.thumb || "";
          row.querySelector(".nm div").textContent = i.title;
          row.querySelector(".nm small").textContent = i.note;
        })
        .catch(() => { row.querySelector(".nm div").textContent = raw + " (nenalezeno)"; });
    });
  }

  function parseInput(q) {
    q = q.trim();
    let m = /[?&]list=([\w-]+)/.exec(q);
    if (m && isPlaylist(m[1])) return { pl: m[1] };
    if (isPlaylist(q)) return { pl: q };
    m = /youtube\.com\/channel\/(UC[\w-]{22})/i.exec(q);
    if (m) return { ch: m[1] };
    m = /youtube\.com\/(@[\w.\-]+)/i.exec(q);
    if (m) return { ch: m[1] };
    if (/^UC[\w-]{22}$/.test(q) || /^@[\w.\-]+$/.test(q)) return { ch: q };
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
      const d = parseInput(q);
      if (d && d.pl) {
        const p = await playlistInfo(d.pl);
        found = [{ entry: d.pl + "|" + p.channelTitle, title: p.channelTitle, note: "playlist: " + p.title, thumb: p.thumb }];
      } else if (d && d.ch) {
        const c = await channelInfo(d.ch);
        found = [{ entry: c.id, title: c.title, thumb: c.thumb }];
      } else {
        const data = await api("search", { part: "snippet", type: "channel", q, maxResults: 8 });
        found = (data.items || []).map((it) => ({
          entry: it.snippet.channelId,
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
    const has = (entry) => parent.lists[parent.sec].some((x) => parseEntry(x).raw === parseEntry(entry).raw);
    found.forEach((c) => {
      box.append(chRow(c, has(c.entry) ? "Přidáno" : "Přidat", (b) => {
        if (has(c.entry)) return;
        parent.lists[parent.sec].push(c.entry);
        b.textContent = "Přidáno";
        renderSetList();
      }));
    });
  }

  async function saveSettings() {
    const msg = $("syncMsg");
    const hide = $("optShorts").checked;
    if (parent.preset) {
      const changed = SECTIONS.some((k) => JSON.stringify(parent.lists[k]) !== JSON.stringify((profiles[parent.preset] || {})[k] || []));
      if (changed) {
        if (!localStorage.getItem(TOKEN_KEY)) {
          // bez tokenu nejde sada změnit pro všechny: uložit jen pro toto zařízení
          try { localStorage.setItem(ADDED_KEY, JSON.stringify(markAdded(localAdded(), profiles[parent.preset], parent.lists))); } catch (_) {}
          localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sections: parent.lists, profile: null, hideShorts: hide }));
          msg.textContent = "Uloženo jen na tomto zařízení (synchronizace není zapnutá).";
          setTimeout(() => location.reload(), 1500);
          return;
        }
        const next = Object.assign({}, profiles, { [parent.preset]: parent.lists,
          _added: markAdded(profiles._added, profiles[parent.preset], parent.lists) });
        msg.textContent = "Ukládám sadu " + parent.preset + " pro všechna zařízení…";
        $("setClose").disabled = true;
        try { await pushProfiles(next); }
        catch (e) { msg.textContent = "Nepodařilo se uložit: " + e.message; $("setClose").disabled = false; return; }
        profiles = next;
        try { localStorage.setItem(PROFILES_CACHE, JSON.stringify(next)); } catch (_) {}
      }
    }
    if (!parent.preset) try { localStorage.setItem(ADDED_KEY, JSON.stringify(markAdded(localAdded(), lists, parent.lists))); } catch (_) {}
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sections: parent.lists, profile: parent.preset, hideShorts: hide }));
    location.reload();
  }

  function setupSync() {
    const st = () => {
      const on = !!localStorage.getItem(TOKEN_KEY);
      $("syncState").textContent = on ? "Zapnutá: změny sad Syn/Dcera se uloží pro všechna zařízení." : "Vypnutá: změny platí jen pro toto zařízení.";
      $("syncOff").classList.toggle("hidden", !on);
    };
    $("syncToggle").addEventListener("click", () => { $("syncBox").classList.toggle("hidden"); st(); });
    $("syncSave").addEventListener("click", async () => {
      const tok = $("syncToken").value.trim();
      if (!tok) return;
      $("syncState").textContent = "Ověřuji token…";
      try {
        const r = await fetch(`https://api.github.com/repos/${REPO}`, { headers: { Authorization: "Bearer " + tok } });
        const j = await r.json();
        if (!r.ok) throw new Error(r.status === 401 ? "neplatný token" : "GitHub " + r.status);
        if (!j.permissions || !j.permissions.push) throw new Error("token nemá právo zápisu do repozitáře");
        localStorage.setItem(TOKEN_KEY, tok);
        $("syncToken").value = "";
        st();
      } catch (e) { $("syncState").textContent = "Token nefunguje: " + e.message; }
    });
    $("syncOff").addEventListener("click", () => { localStorage.removeItem(TOKEN_KEY); st(); });
  }

  function setupParent() {
    buildPinPad();
    setupLongPress();
    $("pinCancel").addEventListener("click", closeParent);
    $("setClose").addEventListener("click", saveSettings);
    $("addBtn").addEventListener("click", searchChannels);
    $("addInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); searchChannels(); } });
    document.querySelectorAll("#setTabs button").forEach((b) => b.addEventListener("click", () => selectSetSec(b.dataset.sec)));
    $("setReset").addEventListener("click", () => {
      const src = parent.preset && CFG.presets && CFG.presets[parent.preset] ? CFG.presets[parent.preset] : DEFAULTS;
      parent.lists[parent.sec] = (src[parent.sec] || []).slice(); renderSetList();
    });
    $("setPin").addEventListener("click", () => startPin("new"));
    setupSync();
    buildPresetButtons();
  }

  function buildPresetButtons() {
    const box = $("presets");
    box.querySelectorAll("button").forEach((b) => b.remove());
    Object.keys(profiles).filter((name) => !name.startsWith("_")).forEach((name) => {
      const b = el("button", "pill", name);
      b.type = "button";
      b.dataset.preset = name;
      b.addEventListener("click", () => {
        const p = profiles[name];
        SECTIONS.forEach((k) => { parent.lists[k] = (p[k] || []).slice(); });
        parent.preset = name;
        renderSetList();
        b.textContent = name + " ✓";
        setTimeout(() => { b.textContent = name; }, 1500);
      });
      box.append(b);
    });
    const own = el("button", "pill", "Jen toto zařízení");
    own.type = "button";
    own.dataset.preset = "";
    own.addEventListener("click", () => { parent.preset = null; renderSetList(); });
    box.append(own);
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
    $("backBtn").addEventListener("click", () => closePlayer());
    $("logo").addEventListener("click", () => {
      if (parent.longFired) { parent.longFired = false; return; }
      if (!$("watch").classList.contains("hidden") && !isShorts()) closePlayer();
    });
    $("vChannel").addEventListener("click", () => {
      const v = state.playing;
      if (!v) return;
      closePlayer();
      state.sec[state.tab].current = v.src.key;
      renderChips(); renderFeed(); window.scrollTo(0, 0);
    });
    document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    $("moreBtn").addEventListener("click", async () => {
      const S = state.sec[state.tab];
      const s = S.sources.find((x) => x.key === S.current);
      if (!s) return;
      $("moreBtn").disabled = true;
      try { await loadVideos(s, true); renderFeed(); }
      catch (e) { setStatus("Nepodařilo se načíst další videa."); }
      finally { $("moreBtn").disabled = false; }
    });
    document.addEventListener("contextmenu", (e) => e.preventDefault());
    setupParent();
    setupSwipe();

    if (!CFG.apiKey || CFG.apiKey.startsWith("SEM_")) { setStatus("Chybí API klíč v souboru config.js."); return; }
    if (saved && (saved.profile || saved.preset)) {
      const cached = (() => { try { return JSON.parse(localStorage.getItem(PROFILES_CACHE) || "null"); } catch (_) { return null; } })();
      if (cached) { profiles = cached; applyProfile(); }
      // čerstvé sady stáhnout max. 4 s, jinak jet z mezipaměti
      const fresh = await Promise.race([fetchProfiles(), new Promise((r) => setTimeout(() => r(null), 4000))]);
      if (fresh) { profiles = fresh; applyProfile(); }
    } else {
      fetchProfiles().then((p) => { profiles = p; buildPresetButtons(); });
    }
    buildPresetButtons();
    const first = SECTIONS.find((k) => lists[k].length);
    renderTabs();
    if (!first) { setStatus("Žádné kanály. Otevřete rodičovské nastavení (5× klepnout na logo)."); return; }
    await switchTab(first);
    SECTIONS.filter((k) => k !== first && lists[k].length).forEach((k) => loadSection(k)); // ostatní na pozadí
  }

  // Obnovení obsahu: iPad/Android drží appku v paměti, takže po návratu (déle než 1 min)
  // se načte znovu. Na hlavní stránce jde obnovit i stažením dolů jako na YouTube.
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const idle = $("parent").classList.contains("hidden") && $("watch").classList.contains("hidden");
    if (hiddenAt && Date.now() - hiddenAt > 60000 && idle) location.reload();
  });
  (function pullToRefresh() {
    const ptr = $("ptr");
    let y0 = null, dy = 0;
    document.addEventListener("touchstart", (e) => {
      y0 = (window.scrollY <= 0 && !$("home").classList.contains("hidden") && $("parent").classList.contains("hidden")) ? e.touches[0].clientY : null;
      dy = 0;
    }, { passive: true });
    document.addEventListener("touchmove", (e) => {
      if (y0 == null) return;
      dy = e.touches[0].clientY - y0;
      if (dy > 0) { ptr.style.height = Math.min(dy / 2, 60) + "px"; ptr.classList.toggle("ready", dy > 110); }
    }, { passive: true });
    document.addEventListener("touchend", () => {
      if (y0 == null) return;
      if (dy > 110) { ptr.classList.add("spin"); location.reload(); }
      else { ptr.style.height = "0"; ptr.classList.remove("ready"); }
      y0 = null;
    });
  })();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  init();
})();
