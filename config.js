// ===== Nastavení dětské appky =====
// Tohle je jediný soubor, který budete běžně upravovat.
window.KIDS_CONFIG = {
  // Klíč k YouTube Data API v3 (Google Cloud Console). Omezte ho na doménu,
  // kde appka poběží (HTTP referrer), a jen na "YouTube Data API v3".
  apiKey: "AIzaSyAVH4BBca-yh_P9aZVjhwk_SIB2fJ-6ekA",

  // Povolené kanály. Stačí handle z adresy kanálu (youtube.com/@NECO)
  // nebo ID kanálu (začíná "UC...").
  // Řádek vypnete dvěma lomítky na začátku.
  channels: [
    // Věda a "wow" efekty
    "@MarkRober",              // vynálezy, pokusy (recenze 8+, občas "damn")
    "@BrickExperimentChannel", // LEGO pokusy, beze slov
    "@DudePerfect",            // triky a soutěže (recenze 7+, bez nadávek)
    // Hrané scénky a výzvy, pohodové
    "@AforAdley",              // hrané příběhy a hry, bez prankování (3–8 let)
    "@VladandNiki",            // hrané scénky, bez násilí
    "@KidsDianaShow",          // hrané scénky, bez násilí
    // Česky
    "UCUrRKIjILjQEIsAnQQKuikw", // ČT Déčko
    // "@RobinsHoodFamily",    // česká rodina, výzvy a výlety (neověřeno)
    // "@vilyambruno",         // BRUNO (občas strašidelné scénky)
  ],

  // true = skrýt Shorts a živá vysílání (jen běžná videa).
  hideShorts: true,

  // Kolik nejnovějších videí z každého kanálu se načte najednou (max 50).
  videosPerPage: 50,

  // Jak dlouho (v hodinách) si appka pamatuje seznam videí, než se zeptá znovu.
  cacheHours: 6,

  // Název nahoře na hlavní obrazovce.
  title: "Naše videa",
};
