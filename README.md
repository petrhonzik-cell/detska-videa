# Naše videa – YouTube jen s povolenými kanály

Jednoduchá webová appka (PWA) pro iPad i Android. Ukazuje jen videa z kanálů
v `config.js` a přehrává je vloženým přehrávačem YouTube, přes který je
naše vlastní vrstva. Děti tak nemůžou kliknout na logo, název, doporučená videa
ani „Sledovat na YouTube“. Po dohrání se místo doporučení YouTube ukáže naše
nabídka dalších videí ze stejného kanálu.

Bez backendu, bez buildu: statické soubory, které stačí nahrát na jakýkoli
HTTPS hosting.

## 1. API klíč (asi 5 minut, zdarma)

1. https://console.cloud.google.com → vytvořit projekt (např. „detska-videa“).
2. *APIs & Services → Library* → **YouTube Data API v3** → Enable.
3. *APIs & Services → Credentials → Create credentials → API key*.
4. U klíče nastavte omezení:
   - *Application restrictions*: **Websites**, např. `https://VAS-UCET.github.io/*`
   - *API restrictions*: jen **YouTube Data API v3**
5. Klíč vložte do `config.js` (`apiKey`).

Denní kvóta zdarma je 10 000 jednotek. Načtení 50 videí z kanálu stojí 1
jednotku a seznam se 6 hodin drží v mezipaměti, takže kvóta reálně nedojde.

## 2. Kanály

V `config.js` v poli `channels` vypište handly kanálů (`@nazev` z adresy
`youtube.com/@nazev`) nebo ID kanálu (`UC…`). `hideShorts: true` schová Shorts
a živá vysílání.

## 3. Hosting

Appka musí běžet přes HTTPS (otevřená přímo ze souboru přehrávač YouTube odmítne).
Nejjednodušší:

- **GitHub Pages**: nový repozitář, nahrát tyto soubory, *Settings → Pages →
  Deploy from branch → main / root*. Adresa bude `https://VAS-UCET.github.io/REPO/`.
- nebo **Netlify Drop** (app.netlify.com/drop): přetáhnout složku.

Změna kanálů = upravit `config.js` a znovu nahrát. Obě zařízení si to převezmou
při dalším spuštění (nejpozději po `cacheHours`).

## 4. iPad (dcera) – Asistovaný přístup

1. V Safari otevřít adresu appky → Sdílet → **Přidat na plochu**.
2. *Nastavení → Zpřístupnění → Asistovaný přístup* → zapnout, nastavit kód.
   (Tam lze nastavit i časový limit.)
3. Spustit appku z plochy → 3× stisknout horní/boční tlačítko → **Spustit**.
   Z appky se pak nedá odejít bez kódu.

Volitelně: *Nastavení → Čas u obrazovky → Omezení obsahu* zakázat aplikaci
YouTube a Safari mimo povolené weby.

## 5. Android (syn) – připnutí aplikace

1. V Chrome otevřít adresu appky → menu ⋮ → **Přidat na plochu / Instalovat
   aplikaci**.
2. *Nastavení → Zabezpečení → Připnutí aplikace* (název se liší podle výrobce,
   hledejte „připnout“) → zapnout a zaškrtnout **Před uvolněním požádat o PIN**.
3. Spustit appku → přehled aplikací (čtvereček) → ikona appky → **Připnout**.

Volitelně: Google Family Link může na tabletu skrýt aplikaci YouTube úplně.

## Co appka neumí

- **Playables** (hry YouTube) nejdou vložit do cizí stránky, tady nebudou.
- Videa, u kterých autor zakázal vkládání, se nepřehrají. Appka místo nich
  nabídne jiná.
- Na iPadu se první spuštění zvuku občas musí potvrdit klepnutím přímo
  doprostřed videa. Appka to pozná a na chvíli pustí klepnutí jen do středu
  obrazu (okraje s odkazy zůstávají zakryté).

## Soubory

- `config.js` – nastavení (klíč, kanály)
- `app.js` – logika (načtení videí přes Data API, přehrávač přes IFrame API)
- `index.html`, `style.css`, `manifest.webmanifest`, ikony
