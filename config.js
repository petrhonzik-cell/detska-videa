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
    // Pro dceru
    "@h2o.official",           // H2O: mořské panny (seriál pro starší děti)
    "@barbie",                 // Barbie, oficiální kanál
    "@netflixfamily",          // Netflix Family: oficiální klipy (i KPop Demon Hunters)
    "@likenastyaofficial",     // Like Nastya: hrané příběhy a výzvy s kamarády
    "@EllieSparkles",          // Ellie Jr. (WildBrain): sestry, výzvy a scénky
    // Pro syna
    "@rollingballsplay",       // hraní Going Balls a dalších kuličkových her
    // "@RobinsHoodFamily",    // česká rodina, výzvy a výlety (neověřeno)
    // "@vilyambruno",         // BRUNO (občas strašidelné scénky)
  ],

  // Záložka Shorts: kanály, ze kterých se berou jen Shorts.
  shorts: [
    "@ArtforKidsHub",          // kreslení s dětmi (4–12 let)
    "@RedTedArt",              // jednoduché tvoření z papíru a krabiček
    "@MisterMaker",            // tvoření, BBC
    "@KyleeMakesIt",           // tvoření pro malé děti
    "@LEGO",                   // oficiální LEGO
    "@BrickExperimentChannel", // LEGO pokusy
    "@MarkRober",              // pokusy a vynálezy
    "@DudePerfect",            // triky
    "@barbie",                 // Barbie
  ],

  // Záložka Hudba: kanál ("@...") nebo playlist ("PL...").
  // Za svislou čáru lze napsat vlastní název čipu.
  music: [
    "PLIx2W_gDlNxew8dgSdMn-s-T9noRgJEMA|HUNTR/X",         // KPop Demon Hunters, Sony
    "@DisneyMusicVEVO",                                   // písničky z Disney pohádek
    "PLG7Rcw-np_6fJKgE9Lhu2gW-cq4bolc2B|Imagine Dragons", // oficiální klipy
    "PL8F17C150B752DFD2|OneRepublic",                     // oficiální klipy
    "PLsvoYlzBrLFAJd4hNQSHw1lYjDKeQB_iU|Coldplay",        // oficiální klipy
    "PLS0lOD11tBQs|KIDZ BOP",                             // hity zpívané dětmi, upravené texty
    "PLkmgvxwG9-dWpEWEbKAt30CW2prKH2wQE|Míša Růžičková",
    "PLPfi7ICeqP2r-7qCsrYjkR8u7pViVeaRZ|Zpívánky",        // Supraphon
    "PLZzG6dvHC4oa2qp2wXI9glVcrHBY2VrOa|Svěrák a Uhlíř",  // playlist od fanouška
    "@SuperSimpleSongs",                                  // anglické dětské písničky
  ],

  // Videa, která se nikdy neukážou (ID z adresy videa).
  blockedVideos: [
    "7wtfhZwyrcc", // Imagine Dragons – Believer (bitka)
    "0I647GU3Jsc", // Imagine Dragons – Natural (temné)
    "89xtgEk9jTo", "I3byJis039I", // Imagine Dragons – Cutthroat
    "mWRsgZuwf_8", // Imagine Dragons – Demons (temné)
    "ktvTqknDobU", // Imagine Dragons – Radioactive (souboj příšer)
    "Dm_BrGu1sHM", // OneRepublic – Assassin's Creed
    "_EmKiQknNHY", "_CcXxtgQgIA", "ztROkFCJSeE", // OneRepublic – Kaiju No. 8 (souboje příšer)
    "cWppAbqm9I8", "mq2dq_KeV0M", // KPop Demon Hunters – Your Idol (démoni)
    "l8Dr7vzMSVE", "nMNvAnkIFyM", "Ve_a9CXjlQc", // KPop Demon Hunters – Takedown (souboje)
  ],

  // Hotové sady pro rodičovské nastavení (tlačítka „Syn“ a „Dcera“).
  presets: {
    Syn: {
      videa: ["@MarkRober", "@BrickExperimentChannel", "@DudePerfect", "@rollingballsplay", "@AforAdley", "@VladandNiki", "UCUrRKIjILjQEIsAnQQKuikw"],
      shorts: ["@ArtforKidsHub", "@RedTedArt", "@MisterMaker", "@LEGO", "@BrickExperimentChannel", "@MarkRober", "@DudePerfect"],
      hudba: ["PLG7Rcw-np_6fJKgE9Lhu2gW-cq4bolc2B|Imagine Dragons", "PL8F17C150B752DFD2|OneRepublic", "PLsvoYlzBrLFAJd4hNQSHw1lYjDKeQB_iU|Coldplay",
              "PLS0lOD11tBQs|KIDZ BOP", "PLkmgvxwG9-dWpEWEbKAt30CW2prKH2wQE|Míša Růžičková", "PLPfi7ICeqP2r-7qCsrYjkR8u7pViVeaRZ|Zpívánky",
              "PLZzG6dvHC4oa2qp2wXI9glVcrHBY2VrOa|Svěrák a Uhlíř", "@SuperSimpleSongs"],
    },
    Dcera: {
      videa: ["@likenastyaofficial", "@EllieSparkles", "@netflixfamily", "@h2o.official", "@barbie", "@AforAdley", "@KidsDianaShow", "@MarkRober", "UCUrRKIjILjQEIsAnQQKuikw"],
      shorts: ["@ArtforKidsHub", "@RedTedArt", "@MisterMaker", "@KyleeMakesIt", "@barbie", "@LEGO"],
      hudba: ["PLIx2W_gDlNxew8dgSdMn-s-T9noRgJEMA|HUNTR/X", "@DisneyMusicVEVO", "PLS0lOD11tBQs|KIDZ BOP",
              "PLsvoYlzBrLFAJd4hNQSHw1lYjDKeQB_iU|Coldplay", "PLkmgvxwG9-dWpEWEbKAt30CW2prKH2wQE|Míša Růžičková",
              "PLPfi7ICeqP2r-7qCsrYjkR8u7pViVeaRZ|Zpívánky", "PLZzG6dvHC4oa2qp2wXI9glVcrHBY2VrOa|Svěrák a Uhlíř"],
    },
  },

  // true = skrýt Shorts a živá vysílání (jen běžná videa).
  hideShorts: true,

  // Kolik nejnovějších videí z každého kanálu se načte najednou (max 50).
  videosPerPage: 50,

  // Jak dlouho (v hodinách) si appka pamatuje seznam videí, než se zeptá znovu.
  cacheHours: 6,

  // Název nahoře na hlavní obrazovce.
  title: "YouTube",
};
