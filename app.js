/* Dětská appka: jen videa z povolených kanálů, přehrávač bez cesty ven. */
(function () {
  "use strict";

  const CFG = Object.assign(
    { apiKey: "", channels: [], hideShorts: true, videosPerPage: 50, cacheHours: 6, title: "Videa" },
    window.KIDS_CONFIG || {}
  );
  const API = "https://www.googleapis.com/youtube/v3/";
  const $ = (id) => document.getElementById(id);

  const state = {
    channels: [],          // {id, title, thumb, playlists: [..], nextPage, videos: [], loaded}
    current: "all",        // id kanálu nebo "all"
    allowedIds: new Set(), // ID povolených videí (pojistka, nic jiného se nepřehraje)
    player: null,
    playerReady: null,
    playing: null,         // přehrávané video
    timer: null,
  };

  // ---------- pomocné ----------
  function setStatus(text) { $("status").textContent = text || ""; }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const ss = String(s).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }

  function cacheGet(key) {
    try {
      const raw = localStorage.getItem("kv:" + key);
      if (!raw) return null;
      const { t, v } = JSON.parse(raw);
      if (Date.now() - t > CFG.cacheHours * 3600e3) return null;
      return v;
    } catch (_) { return null; }
  }
  function cacheSet(key, v) {
    try { localStorage.setItem("kv:" + key, JSON.stringify({ t: Date.now(), v })); } catch (_) {}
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
    const cacheKey = "ch:" + entry;
    const cached = cacheGet(cacheKey);
    if (cached) return cached;

    const params = { part: "snippet,contentDetails" };
    if (/^UC[\w-]{22}$/.test(entry)) params.id = entry;
    else params.forHandle = entry.startsWith("@") ? entry : "@" + entry;

    const data = await api("channels", params);
    const item = data.items && data.items[0];
    if (!item) throw new Error("Kanál nenalezen: " + entry);

    const id = item.id;
    const uploads = item.contentDetails.relatedPlaylists.uploads; // UU...
    const sn = item.snippet;
    const ch = {
      id,
      title: sn.title,
      thumb: (sn.thumbnails.medium || sn.thumbnails.default).url,
      // UULF... = jen běžná videa (bez Shorts a živých vysílání). Neoficiální,
      // proto je záložní UU... (všechno nahrané).
      playlists: CFG.hideShorts ? ["UULF" + id.slice(2), uploads] : [uploads],
    };
    cacheSet(cacheKey, ch);
    return ch;
  }

  async function loadVideos(ch, more) {
    if (ch.loaded && !more) return;
    const cacheKey = "pl:" + ch.id + ":" + (CFG.hideShorts ? 1 : 0);
    if (!more) {
      const cached = cacheGet(cacheKey);
      if (cached) {
        Object.assign(ch, cached, { loaded: true });
        ch.videos.forEach((v) => state.allowedIds.add(v.id));
        return;
      }
    }
    let lastErr;
    while (ch.playlists.length) {
      try {
        const params = {
          part: "snippet,status",
          playlistId: ch.playlists[0],
          maxResults: Math.min(50, CFG.videosPerPage || 50),
        };
        if (more && ch.nextPage) params.pageToken = ch.nextPage;
        const data = await api("playlistItems", params);
        const vids = (data.items || [])
          .filter((it) => it.status && it.status.privacyStatus === "public")
          .map((it) => {
            const s = it.snippet, th = s.thumbnails || {};
            return {
              id: s.resourceId.videoId,
              title: s.title,
              thumb: (th.high || th.medium || th.default || {}).url,
              date: s.publishedAt,
              channelId: ch.id,
              channelTitle: ch.title,
            };
          });
        ch.videos = more ? (ch.videos || []).concat(vids) : vids;
        ch.nextPage = data.nextPageToken || null;
        ch.loaded = true;
        ch.videos.forEach((v) => state.allowedIds.add(v.id));
        if (!more) cacheSet(cacheKey, { videos: ch.videos, nextPage: ch.nextPage, playlists: ch.playlists });
        return;
      } catch (e) {
        lastErr = e;
        // Playlist UULF nemusí u některých kanálů existovat -> zkusit další.
        if (e.status === 404 && ch.playlists.length > 1) { ch.playlists.shift(); continue; }
        throw e;
      }
    }
    throw lastErr || new Error("Žádná videa");
  }

  // ---------- vykreslení ----------
  function renderChannels() {
    const nav = $("channels");
    nav.textContent = "";
    const mk = (id, label, imgUrl) => {
      const b = el("button", "chan" + (state.current === id ? " active" : ""));
      b.type = "button";
      if (imgUrl) { const i = el("img"); i.src = imgUrl; i.alt = ""; i.referrerPolicy = "no-referrer"; b.append(i); }
      else b.append(el("div", "all", "★"));
      b.append(el("span", null, label));
      b.addEventListener("click", () => selectChannel(id));
      return b;
    };
    if (state.channels.length > 1) nav.append(mk("all", "Vše", null));
    state.channels.forEach((c) => nav.append(mk(c.id, c.title, c.thumb)));
  }

  function card(v, showChannel) {
    const b = el("button", "card");
    b.type = "button";
    const i = el("img");
    i.loading = "lazy"; i.alt = ""; i.referrerPolicy = "no-referrer";
    if (v.thumb) i.src = v.thumb;
    b.append(i, el("div", "t", v.title));
    if (showChannel) b.append(el("div", "c", v.channelTitle));
    b.addEventListener("click", () => openVideo(v));
    return b;
  }

  function currentList() {
    if (state.current === "all") {
      return state.channels
        .flatMap((c) => c.videos || [])
        .sort((a, b) => (a.date < b.date ? 1 : -1));
    }
    const ch = state.channels.find((c) => c.id === state.current);
    return (ch && ch.videos) || [];
  }

  function renderVideos() {
    const grid = $("videos");
    grid.textContent = "";
    const list = currentList();
    list.forEach((v) => grid.append(card(v, state.current === "all")));
    const ch = state.channels.find((c) => c.id === state.current);
    $("more").classList.toggle("hidden", !(ch && ch.nextPage));
    if (!list.length) setStatus("Tady zatím nic není.");
    else setStatus("");
  }

  async function selectChannel(id) {
    state.current = id;
    renderChannels();
    renderVideos();
    window.scrollTo(0, 0);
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

  async function openVideo(v) {
    if (!state.allowedIds.has(v.id)) return; // jen videa z povolených kanálů
    state.playing = v;
    $("browse").classList.add("hidden");
    $("player").classList.remove("hidden");
    $("endscreen").classList.add("hidden");
    setShield(false);
    await loadYTApi();

    const vars = {
      autoplay: 1,
      controls: 0,        // vlastní ovládání, YouTube lišta se nezobrazí
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3,  // bez anotací
      playsinline: 1,     // iPad: nepřepínat do systémového přehrávače
      rel: 0,             // případná doporučení jen ze stejného kanálu
      cc_load_policy: 0,
      origin: location.origin,
    };
    if (!state.player) {
      state.player = new YT.Player("yt", {
        videoId: v.id,
        playerVars: vars,
        events: { onStateChange: onState, onError: onError, onReady: (e) => { e.target.playVideo(); ensureStarted(); } },
      });
    } else {
      state.player.loadVideoById(v.id);
      ensureStarted();
    }
    clearInterval(state.timer);
    state.timer = setInterval(tick, 500);
  }

  function closePlayer() {
    clearInterval(state.timer);
    clearTimeout(state.startTimer);
    $("shield").classList.remove("passthrough");
    if (state.player && state.player.stopVideo) state.player.stopVideo();
    $("player").classList.add("hidden");
    $("browse").classList.remove("hidden");
    state.playing = null;
  }

  // Pokud se video po klepnutí nerozjede (iPad blokuje zvuk z vnější vrstvy),
  // necháme dítě klepnout přímo doprostřed videa.
  function ensureStarted() {
    clearTimeout(state.startTimer);
    state.startTimer = setTimeout(() => {
      const p = state.player;
      if (!p || !p.getPlayerState) return;
      const st = p.getPlayerState();
      if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) {
        $("shield").classList.add("passthrough");
      }
    }, 1500);
  }

  function setShield(playing) {
    if (playing) { clearTimeout(state.startTimer); $("shield").classList.remove("passthrough"); }
    $("shield").classList.toggle("playing", playing);
    $("playBtn").textContent = playing ? "❚❚" : "▶";
  }

  function onState(e) {
    const S = YT.PlayerState;
    if (e.data === S.PLAYING) { setShield(true); $("endscreen").classList.add("hidden"); }
    else if (e.data === S.ENDED) { setShield(false); showEndscreen(); }
    else if (e.data === S.PAUSED || e.data === S.CUED) setShield(false);
  }

  function onError() {
    // 101/150 = autor zakázal vkládání videa jinam. Nabídneme další.
    setShield(false);
    showEndscreen("Tohle video tady nejde pustit. Vyber jiné:");
  }

  function showEndscreen(msg) {
    const v = state.playing;
    const ch = v && state.channels.find((c) => c.id === v.channelId);
    const list = ((ch && ch.videos) || []).filter((x) => x.id !== (v && v.id));
    // nejdřív videa, která následují po tomhle, pak zbytek
    const idx = ((ch && ch.videos) || []).findIndex((x) => x.id === (v && v.id));
    const ordered = idx >= 0 ? list.slice(idx).concat(list.slice(0, idx)) : list;
    const box = $("endscreen");
    box.querySelector("h2").textContent = msg || "Co dál?";
    const grid = $("nextGrid");
    grid.textContent = "";
    ordered.slice(0, 12).forEach((x) => grid.append(card(x, false)));
    box.classList.remove("hidden");
  }

  function togglePlay() {
    const p = state.player;
    if (!p || !p.getPlayerState) return;
    if (p.getPlayerState() === YT.PlayerState.PLAYING) p.pauseVideo();
    else { p.playVideo(); ensureStarted(); }
  }

  function tick() {
    const p = state.player;
    if (!p || !p.getDuration) return;
    const d = p.getDuration() || 0, c = p.getCurrentTime() || 0;
    $("tCur").textContent = fmt(c);
    $("tDur").textContent = fmt(d);
    $("barFill").style.width = d ? (100 * c / d) + "%" : "0";
  }

  function seekFromEvent(ev) {
    const p = state.player;
    if (!p || !p.getDuration) return;
    const r = $("bar").getBoundingClientRect();
    const x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    const frac = Math.min(1, Math.max(0, x / r.width));
    p.seekTo(frac * p.getDuration(), true);
    tick();
  }

  // ---------- start ----------
  async function init() {
    document.title = CFG.title;
    $("appTitle").textContent = CFG.title;

    $("shield").addEventListener("click", togglePlay);
    document.querySelectorAll(".guard").forEach((g) => g.addEventListener("click", togglePlay));
    $("playBtn").addEventListener("click", togglePlay);
    $("backBtn").addEventListener("click", closePlayer);
    $("bar").addEventListener("pointerdown", seekFromEvent);
    $("moreBtn").addEventListener("click", async () => {
      const ch = state.channels.find((c) => c.id === state.current);
      if (!ch) return;
      $("moreBtn").disabled = true;
      try { await loadVideos(ch, true); renderVideos(); }
      catch (e) { setStatus("Nepodařilo se načíst další videa."); }
      finally { $("moreBtn").disabled = false; }
    });
    // žádné kontextové menu / dlouhé podržení na odkazech a obrázcích
    document.addEventListener("contextmenu", (e) => e.preventDefault());

    if (!CFG.apiKey || CFG.apiKey.startsWith("SEM_")) {
      setStatus("Chybí API klíč v souboru config.js.");
      return;
    }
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
    renderChannels();
    renderVideos();
    if (errors.length) setStatus(($("status").textContent ? $("status").textContent + "\n" : "") + "Problém: " + errors.join("; "));
  }

  init();
})();
