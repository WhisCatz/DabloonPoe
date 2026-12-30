// "What's new": shown once in the main window, the first time an updated version starts.
// Add an entry for each release (newest first); a release without one shows nothing.

export interface Text {
  en: string;
  fr: string;
  es?: string;
}

export interface ReleaseNotes {
  /** "0.3.6": betas of that version show it too. */
  version: string;
  /** New features, or only bug fixes. */
  kind: "features" | "fixes";
  title: Text;
  intro?: Text;
  /** `discord`: a button to the Discord server under the list. */
  sections: { heading?: Text; items: Text[]; discord?: boolean }[];
}

/** A title kept in English in every language. */
const sameEverywhere = (text: string): Text => ({ en: text, fr: text, es: text });

export const RELEASE_NOTES: ReleaseNotes[] = [
{
  "version": "0.5.1",
  "kind": "features",
  "title": {
    "en": "Regex Presets, Fast Fill Currency Flips & Trade Overlay Polish",
    "fr": "Regex Presets, Fast Fill Currency Flips & Trade Overlay Polish"
  },
  "sections": [
    {
      "items": [
        {
          "en": "New Regex presets tab (Options → Regex): save PoE2 vendor and stash highlight regexes with custom shortcuts that focus the search box (Ctrl+F), paste the regex, and restore your clipboard.",
          "fr": "New Regex presets tab (Options → Regex): save PoE2 vendor and stash highlight regexes with custom shortcuts that focus the search box (Ctrl+F), paste the regex, and restore your clipboard."
        },
        {
          "en": "Currency Flips & Faustus Playbook: added Fast Fill mode, ratio bounds, and clearer Faustus ratio formatting for more reliable flip routes.",
          "fr": "Currency Flips & Faustus Playbook: added Fast Fill mode, ratio bounds, and clearer Faustus ratio formatting for more reliable flip routes."
        },
        {
          "en": "Price Check & Market polish: cleaner Trade header layout and muted filter hierarchy, refined currency popup and Currency Exchange copy, clearer recovery action buttons, and hidden Q20 badge clutter.",
          "fr": "Price Check & Market polish: cleaner Trade header layout and muted filter hierarchy, refined currency popup and Currency Exchange copy, clearer recovery action buttons, and hidden Q20 badge clutter."
        }
      ]
    }
  ]
},
{
  "version": "0.5.0",
  "kind": "features",
  "title": {
    "en": "Ashen & Vellum Themes, Stash Value Scanner, Currency Flips, Find Upgrade & Smarter Price Checks",
    "fr": "Ashen & Vellum Themes, Stash Value Scanner, Currency Flips, Find Upgrade & Smarter Price Checks"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Ashen Reliquary (dark) and Vellum & Silver (light) themes with a unified compact overlay tab bar (Price Check, Upgrade, Comparison, Gear, Stash, Flips), centered overlay spawn, and cleaner Settings spacing.",
          "fr": "Ashen Reliquary (dark) and Vellum & Silver (light) themes with a unified compact overlay tab bar (Price Check, Upgrade, Comparison, Gear, Stash, Flips), centered overlay spawn, and cleaner Settings spacing."
        },
        {
          "en": "Zero-login Stash Value scanner: scan open specialty stash tabs on demand, price stacks with poe.ninja, see on-tab value badges, and search across your scanned stash.",
          "fr": "Zero-login Stash Value scanner: scan open specialty stash tabs on demand, price stacks with poe.ninja, see on-tab value badges, and search across your scanned stash."
        },
        {
          "en": "Currency Flips & Faustus Trade Playbook: read-only top Divine and Chaos cross-currency routes from GGG's hourly Currency Exchange digest with direct-pair comparison and stock / Fill Risk filtering.",
          "fr": "Currency Flips & Faustus Trade Playbook: read-only top Divine and Chaos cross-currency routes from GGG's hourly Currency Exchange digest with direct-pair comparison and stock / Fill Risk filtering."
        },
        {
          "en": "Find Upgrade trade searches from Gear and Comparison views with interactive Core/Optional stat checkboxes, plus optional local POESESSID support in Settings for authenticated PoE2 trade searches.",
          "fr": "Find Upgrade trade searches from Gear and Comparison views with interactive Core/Optional stat checkboxes, plus optional local POESESSID support in Settings for authenticated PoE2 trade searches."
        },
        {
          "en": "Smarter price checking: Ridge log-price regression league meta-weights, flexible rare mod matching (≥ K of N), tier/quality-aware Estimated Value, bait lowball flagging, Twice Corrupted / Waystone / Quality filters, crafting base defaults, and a 10% default Relax step.",
          "fr": "Smarter price checking: Ridge log-price regression league meta-weights, flexible rare mod matching (≥ K of N), tier/quality-aware Estimated Value, bait lowball flagging, Twice Corrupted / Waystone / Quality filters, crafting base defaults, and a 10% default Relax step."
        }
      ]
    }
  ]
},
{
  "version": "0.4.0",
  "kind": "features",
  "title": {
    "en": "Redesigned Settings, 2-Column Gear Compare, Expedition Cheatsheet & Signed Updates",
    "fr": "Redesigned Settings, 2-Column Gear Compare, Expedition Cheatsheet & Signed Updates"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Obsidian-inspired 2-column Settings overhaul with focused Core Features tabs, clearer league auto-follow labeling, and a single 50%–100% Modifier values slider.",
          "fr": "Obsidian-inspired 2-column Settings overhaul with focused Core Features tabs, clearer league auto-follow labeling, and a single 50%–100% Modifier values slider."
        },
        {
          "en": "2-column side-by-side gear comparison with verdicts, percent deltas, collapsible modifiers, a visual paper doll (simplified to Main Hand / Off Hand), and S+/S/A/B/C stat rank chips.",
          "fr": "2-column side-by-side gear comparison with verdicts, percent deltas, collapsible modifiers, a visual paper doll (simplified to Main Hand / Off Hand), and S+/S/A/B/C stat rank chips."
        },
        {
          "en": "Expedition Cheatsheet overlay (Ctrl+G) and parchment dark-ink OCR matching for Island Rumours, Unique Maps, Bosses, and Sagas, plus clearer Highlight most expensive line scope for Expedition runes, rewards, and Currency tab stacks.",
          "fr": "Expedition Cheatsheet overlay (Ctrl+G) and parchment dark-ink OCR matching for Island Rumours, Unique Maps, Bosses, and Sagas, plus clearer Highlight most expensive line scope for Expedition runes, rewards, and Currency tab stacks."
        },
        {
          "en": "Signed in-app updates via the Windows installer, a live Divine ↔ Chaos ratio badge in the Price check header (with official CDN icons), and removal of the unused in-app Advanced Trading overlay in favor of the direct trade site link.",
          "fr": "Signed in-app updates via the Windows installer, a live Divine ↔ Chaos ratio badge in the Price check header (with official CDN icons), and removal of the unused in-app Advanced Trading overlay in favor of the direct trade site link."
        }
      ]
    }
  ]
},
{
  "version": "0.3.53",
  "kind": "features",
  "title": {
    "en": "Well of Souls Far-Right Tiers & Ranks, Synergy Gear Score & Settings Cleanup",
    "fr": "Well of Souls Far-Right Tiers & Ranks, Synergy Gear Score & Settings Cleanup"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Well of Souls Screen Read now aligns clean single tiers (T1, T2…) with native build-profile stat rank badges (S+, S, A, B) on the far-right of each option, removes the floating 'Experimental OCR' disclaimer bloat, and detects stale last-checked item mismatches.",
          "fr": "Well of Souls Screen Read now aligns clean single tiers (T1, T2…) with native build-profile stat rank badges (S+, S, A, B) on the far-right of each option, removes the floating 'Experimental OCR' disclaimer bloat, and detects stale last-checked item mismatches."
        },
        {
          "en": "Synergy-aware 4-tier Gear Score (Brick / Good / Great / Legendary), live Market preset, expanded slot coverage, hybrid row polish, and unticked row tooltips.",
          "fr": "Synergy-aware 4-tier Gear Score (Brick / Good / Great / Legendary), live Market preset, expanded slot coverage, hybrid row polish, and unticked row tooltips."
        },
        {
          "en": "Rate-limit and reliability improvements: poe.ninja unique pricing, manual search default, pooled HTTP client, Fetch/Cloudflare visibility, and PoE2 focus gating for Shift+Space.",
          "fr": "Rate-limit and reliability improvements: poe.ninja unique pricing, manual search default, pooled HTTP client, Fetch/Cloudflare visibility, and PoE2 focus gating for Shift+Space."
        },
        {
          "en": "Removed dead crafting-overlay settings (unused text colours and overlay checkboxes), refreshed Item check and Compare with my gear descriptions, and added a first-run PoE account prompt.",
          "fr": "Removed dead crafting-overlay settings (unused text colours and overlay checkboxes), refreshed Item check and Compare with my gear descriptions, and added a first-run PoE account prompt."
        }
      ]
    }
  ]
},
{
  "version": "0.3.52",
  "kind": "features",
  "title": {
    "en": "Stat Ranking Presets, Multi-Bucket Totals & Gear Score Parity",
    "fr": "Stat Ranking Presets, Multi-Bucket Totals & Gear Score Parity"
  },
  "sections": [
    {
      "items": [
        {
          "en": "5-tier Stat Ranking (S+ / S / A / B / C / Ignore) with a beginner-friendly Simple Builder, bundled Market Value (League Meta) default preset, 7 core archetypes, Ascendancy quick-picks, Replace/Merge stacking, DBP1 share codes, and optional PoB2 smart-import.",
          "fr": "5-tier Stat Ranking (S+ / S / A / B / C / Ignore) with a beginner-friendly Simple Builder, bundled Market Value (League Meta) default preset, 7 core archetypes, Ascendancy quick-picks, Replace/Merge stacking, DBP1 share codes, and optional PoB2 smart-import."
        },
        {
          "en": "Price-check rank badges (S+ / S / A / B / C) with configurable auto-ticking, covered-total hover tooltips, and visual HYBRID modifier pairing.",
          "fr": "Price-check rank badges (S+ / S / A / B / C) with configurable auto-ticking, covered-total hover tooltips, and visual HYBRID modifier pairing."
        },
        {
          "en": "Added Total Rarity and Total Spirit weighted sums, plus Total Movement Speed, Total Attributes, and Total % max Energy Shield pseudo totals, and fixed plural 'Has # Charm Slots' lookups.",
          "fr": "Added Total Rarity and Total Spirit weighted sums, plus Total Movement Speed, Total Attributes, and Total % max Energy Shield pseudo totals, and fixed plural 'Has # Charm Slots' lookups."
        },
        {
          "en": "Merged Build profiles directly into Item check, fixed whole-number Gear Score parity between your item and trade listings, and fixed active sidebar tab contrast.",
          "fr": "Merged Build profiles directly into Item check, fixed whole-number Gear Score parity between your item and trade listings, and fixed active sidebar tab contrast."
        }
      ]
    }
  ]
},
{
  "version": "0.3.41",
  "kind": "features",
  "title": {
    "en": "Ready for patch 1.0.1",
    "fr": "Prêt pour le patch 1.0.1",
    "es": "Listo para el parche 1.0.1"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Patch 1.0.1 data: new values and chances on rings and amulets, new bases, essences and Runeforging recipes, reforging modifiers, instilling recipes, and new items in price searches.",
          "fr": "Données du patch 1.0.1 : nouvelles valeurs et chances sur les anneaux et amulettes, nouvelles bases, essences et recettes de Runeforging, modificateurs de reforgeage, recettes d'instillation, et nouveaux objets dans les recherches de prix.",
          "es": "Datos del parche 1.0.1: nuevos valores y probabilidades en anillos y amuletos, nuevas bases, esencias y recetas de Runeforging, modificadores de reforja, recetas de instilación y nuevos objetos en las búsquedas de precios."
        },
        {
          "en": "An item found before the patch keeps its tier. A chance marked “≈” is approximate: GGG only gives rounded figures. What has no known rule yet is said so.",
          "fr": "Un objet trouvé avant le patch garde son tier. Une chance marquée « ≈ » est approximative : GGG ne donne que des chiffres arrondis. Ce dont les règles ne sont pas encore connues est signalé.",
          "es": "Un objeto encontrado antes del parche conserva su grado. Una probabilidad marcada con «≈» es aproximada: GGG solo da cifras redondeadas. Se indica lo que aún no tiene reglas conocidas."
        },
        {
          "en": "Wealth reads the game's Currency tab again: the patch had changed its look.",
          "fr": "Richesse lit de nouveau l'onglet de devises du jeu : le patch avait changé son apparence.",
          "es": "Riqueza vuelve a leer la pestaña de objetos monetarios del juego: el parche había cambiado su aspecto."
        },
        {
          "en": "New: the screen read (Alt + B by default) on the Currency tab shows the price of each stack in its cell, and the total. The free slots at the bottom aren't read.",
          "fr": "Nouveau : la lecture d'écran (Alt + B par défaut) sur l'onglet de devises affiche le prix de chaque pile dans sa case, et le total. Les emplacements libres du bas ne sont pas lus.",
          "es": "Nuevo: la lectura de pantalla (Alt + B por defecto) en la pestaña de objetos monetarios muestra el precio de cada pila en su casilla, y el total. Los huecos libres de abajo no se leen."
        },
        {
          "en": "This reading was checked in the game at 1440p only. At other sizes (1080p, 4K…), it hasn't been checked yet on real captures of the new tab: compare the counts with the game.",
          "fr": "Cette lecture a été vérifiée en jeu en 1440p seulement. Aux autres tailles (1080p, 4K…), elle ne l'a pas encore été sur de vraies captures du nouvel onglet : comparez les quantités avec le jeu.",
          "es": "Esta lectura solo se ha comprobado en el juego a 1440p. En otros tamaños (1080p, 4K…), aún no se ha comprobado con capturas reales de la nueva pestaña: compare las cantidades con el juego."
        }
      ]
    }
  ]
},
{
  "version": "0.3.40",
  "kind": "features",
  "title": {
    "en": "A quieter theme: Slate and gold",
    "fr": "Un thème plus sobre : Ardoise et or",
    "es": "Un tema más sobrio: Pizarra y oro"
  },
  "sections": [
    {
      "items": [
        {
          "en": "New theme, Slate and gold, for players who find Stained glass too colourful: dark slate with thin gold lines.",
          "fr": "Nouveau thème, Ardoise et or, pour ceux qui trouvent Vitrail trop coloré : ardoise sombre et fins liserés or.",
          "es": "Nuevo tema, Pizarra y oro, para quienes encuentran Vidriera demasiado colorido: pizarra oscura con finas líneas doradas."
        },
        {
          "en": "Choose it in Options → Language and window → Theme. Stained glass stays the default.",
          "fr": "À choisir dans Options → Langue et fenêtre → Thème. Vitrail reste le thème par défaut.",
          "es": "Se elige en Opciones → Idioma y ventana → Tema. Vidriera sigue siendo el tema predeterminado."
        }
      ]
    }
  ]
},
{
  "version": "0.3.39",
  "kind": "features",
  "title": sameEverywhere("NOW I HAVE A NEW SKIN HO-HO-HO"),
  "sections": [
    {
      "items": [
        {
          "en": "New look, Stained glass, for every window. What you ticked is lit, the rest stays calm over the game.",
          "fr": "Nouveau style, Vitrail, pour toutes les fenêtres. Ce que vous cochez s'éclaire, le reste est plus discret par-dessus le jeu.",
          "es": "Nuevo estilo, Vidriera, para todas las ventanas. Lo que marca se ilumina y el resto queda más discreto sobre el juego."
        },
        {
          "en": "Functions and shortcuts are unchanged.",
          "fr": "Les fonctions et les raccourcis ne changent pas.",
          "es": "Las funciones y los atajos no cambian."
        },
        {
          "en": "The colours you chose are kept. One too dark to read is shown lighter, without changing your setting.",
          "fr": "Les couleurs que vous avez choisies sont gardées. Une couleur trop sombre pour être lue est affichée plus claire, sans changer votre réglage.",
          "es": "Los colores que eligió se conservan. Un color demasiado oscuro para leerse se muestra más claro, sin cambiar su ajuste."
        },
        {
          "en": "If you still had the former default theme, it changes once to Stained glass. Amethyst and gold, and Minimal, stay available in Options → Language and window.",
          "fr": "Si vous aviez encore l'ancien thème par défaut, il passe une seule fois à Vitrail. Améthyste et or, et Minimal, restent disponibles dans Options → Langue et fenêtre.",
          "es": "Si aún tenía el tema predeterminado anterior, pasa una sola vez a Vidriera. Amatista y oro, y Minimal, siguen disponibles en Opciones → Idioma y ventana."
        },
        {
          "en": "Easier to read: tiers, ticks and states are never told by colour alone, and the element reached with the keyboard is outlined.",
          "fr": "Plus lisible : les tiers, les cases et les états ne dépendent jamais de la seule couleur, et l'élément atteint au clavier est entouré.",
          "es": "Más fácil de leer: los tiers, las casillas y los estados nunca dependen solo del color, y el elemento alcanzado con el teclado aparece enmarcado."
        },
        {
          "en": "New font made for easy reading, Atkinson Hyperlegible Next. It comes with the application, nothing is downloaded.",
          "fr": "Nouvelle police conçue pour être facile à lire, Atkinson Hyperlegible Next. Elle est fournie avec l'application, rien n'est téléchargé.",
          "es": "Nueva fuente pensada para leer con facilidad, Atkinson Hyperlegible Next. Viene con la aplicación, no se descarga nada."
        }
      ]
    }
  ]
},
{
  "version": "0.3.38",
  "kind": "features",
  "title": {
    "en": "Wealth in 4K, to test",
    "fr": "Richesse en 4K, à tester",
    "es": "Riqueza en 4K, para probar"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Wealth: Refresh now works in 4K, 16:9 or ultrawide, and in any game window from 1080 to 2880 px high. Before, only 1080 and 1440 were accepted. Nothing changes at 1080 and 1440.",
          "fr": "Richesse : Actualiser marche maintenant en 4K, 16:9 ou ultralarge, et dans toute fenêtre de jeu de 1080 à 2880 px de haut. Avant, seuls 1080 et 1440 étaient acceptés. Rien ne change en 1080 et en 1440.",
          "es": "Riqueza: Actualizar funciona ahora en 4K, 16:9 o ultrapanorámico, y en cualquier ventana del juego de 1080 a 2880 px de alto. Antes solo se admitían 1080 y 1440. Nada cambia en 1080 y 1440."
        }
      ]
    },
    {
      "heading": {
        "en": "To test, with your feedback on Discord",
        "fr": "À tester, avec vos retours sur Discord",
        "es": "Para probar, con sus comentarios en Discord"
      },
      "items": [
        {
          "en": "Reading at these new sizes is still being tested: compare the counts with the game.",
          "fr": "La lecture à ces nouvelles tailles est encore en test : comparez les quantités avec le jeu.",
          "es": "La lectura a estos nuevos tamaños sigue en pruebas: compare las cantidades con el juego."
        },
        {
          "en": "If a count is wrong, report it on Discord with two screenshots: the full game screen with the Currency tab open (PNG, not resized or cropped), and LazyPoe2's result showing the error. Also give your screen resolution and whether HDR is on. Hide the names, not the numbers.",
          "fr": "Si une quantité est fausse, signalez-la sur Discord avec deux captures : l'écran du jeu en entier avec l'onglet de devises ouvert (PNG, ni redimensionné ni recadré), et le résultat de LazyPoe2 qui montre l'erreur. Donnez aussi la résolution de votre écran et dites si le HDR est activé. Cachez les noms, pas les nombres.",
          "es": "Si una cantidad es errónea, comuníquelo en Discord con dos capturas: la pantalla completa del juego con la pestaña de objetos monetarios abierta (PNG, sin redimensionar ni recortar) y el resultado de LazyPoe2 que muestra el error. Indique también la resolución de su pantalla y si el HDR está activado. Oculte los nombres, no los números."
        },
        {
          "en": "Unreadable counters are left out of the total, so it can be too low. “Unreadable” (“Unknown” in the list) is not a wrong count. At these new sizes, empty slots are shown as unreadable too.",
          "fr": "Les compteurs illisibles ne sont pas dans le total, qui peut donc être trop bas. « Illisible » (« Inconnu » dans la liste) n'est pas une quantité fausse. À ces nouvelles tailles, les emplacements vides sont aussi affichés comme illisibles.",
          "es": "Los contadores ilegibles no entran en el total, que por eso puede ser demasiado bajo. «Ilegible» («Desconocida» en la lista) no es una cantidad errónea. A estos nuevos tamaños, los huecos vacíos también aparecen como ilegibles."
        },
        {
          "en": "You take the screenshots: LazyPoe2 sends and saves none.",
          "fr": "C'est vous qui faites les captures : LazyPoe2 n'en envoie et n'en enregistre aucune.",
          "es": "Las capturas las hace usted: LazyPoe2 no envía ni guarda ninguna."
        }
      ],
      "discord": true
    }
  ]
},
{
  "version": "0.3.37",
  "kind": "fixes",
  "title": {
    "en": "Right tiers at the Well of Souls, windows that stay open",
    "fr": "Les bons tiers au Puits des âmes, des fenêtres qui restent ouvertes",
    "es": "Los grados correctos en el Pozo de las almas y ventanas que no se cierran"
  },
  "sections": [
    {
      "items": [
        {
          "en": "At the Well of Souls, the tiers shown on screen are now those of the item you are revealing. They could be those of another kind of item: evasion boots showed the tiers of a shield.",
          "fr": "Au Puits des âmes, les tiers affichés à l'écran sont maintenant ceux de l'objet que vous révélez. Ils pouvaient être ceux d'un autre type d'objet : des bottes d'évasion affichaient les tiers d'un bouclier.",
          "es": "En el Pozo de las almas, los grados que se muestran en pantalla son ahora los del objeto que usted revela. Podían ser los de otro tipo de objeto: unas botas de evasión mostraban los grados de un escudo."
        },
        {
          "en": "The item is named above the tiers. If LazyPoe2 doesn't recognise it, it no longer shows a doubtful tier: a message says what to do, with your own shortcuts.",
          "fr": "L'objet est nommé au-dessus des tiers. Si LazyPoe2 ne le reconnaît pas, il n'affiche plus de tier douteux : un message dit quoi faire, avec vos propres raccourcis.",
          "es": "El objeto aparece nombrado encima de los grados. Si LazyPoe2 no lo reconoce, ya no muestra un grado dudoso: un mensaje dice qué hacer, con sus propios atajos."
        },
        {
          "en": "Items copied from a French or Spanish game: the tiers of a modifier are now those of the item's own base.",
          "fr": "Objets copiés depuis un jeu en français ou en espagnol : les tiers d'un modificateur sont maintenant ceux de la base de l'objet.",
          "es": "Objetos copiados desde un juego en francés o en español: los grados de un modificador son ahora los de la base del objeto."
        },
        {
          "en": "Advanced Trading and Advanced Crafting no longer close by themselves when you search, pick something, use a list or move the mouse away. A click in the game, Alt-Tab, the close shortcut and the × still close them. The price check and the mod check are protected too, except that the mod check still closes when you move the mouse away.",
          "fr": "L'Échange avancé et l'Artisanat avancé ne se ferment plus tout seuls quand vous cherchez, choisissez un élément, utilisez une liste ou éloignez la souris. Un clic dans le jeu, Alt-Tab, le raccourci de fermeture et la croix × les ferment toujours. La recherche de prix et l'analyse des mods sont protégées aussi, mais l'analyse des mods se ferme toujours quand vous éloignez la souris.",
          "es": "El Comercio avanzado y la Fabricación avanzada ya no se cierran solos cuando busca, elige algo, usa una lista o aleja el ratón. Un clic en el juego, Alt-Tab, el atajo de cierre y la × los siguen cerrando. La consulta de precio y la revisión de mods también están protegidas, pero la revisión de mods se sigue cerrando al alejar el ratón."
        },
        {
          "en": "Copy the same item again, and Advanced Trading and Advanced Crafting show your search, its results and your steps as you left them, until LazyPoe2 restarts.",
          "fr": "Copiez de nouveau le même objet : l'Échange avancé et l'Artisanat avancé retrouvent votre recherche, ses résultats et vos étapes, jusqu'au redémarrage de LazyPoe2.",
          "es": "Copie de nuevo el mismo objeto: el Comercio avanzado y la Fabricación avanzada recuperan su búsqueda, sus resultados y sus pasos, hasta que LazyPoe2 se reinicie."
        }
      ]
    }
  ]
},
{
  "version": "0.3.36",
  "kind": "features",
  "title": {
    "en": "Price searches without hidden filters, and guided crafting",
    "fr": "Des recherches de prix sans filtre caché, et un artisanat guidé",
    "es": "Búsquedas de precio sin filtros ocultos y fabricación guiada"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Price searches no longer leave out any item because of its state: Corrupted, Mirrored, Sanctified and Fractured all start on “With or without”, gems included. To filter, choose Yes or No in the lists of the price check or of Advanced Trading, then search again.",
          "fr": "Les recherches de prix n'écartent plus aucun objet à cause de son état : corrompu, reflété, sanctifié et fracturé partent tous sur « Avec ou sans », gemmes comprises. Pour filtrer, choisissez Oui ou Non dans les listes de la recherche de prix ou de l'Échange avancé, puis relancez la recherche.",
          "es": "Las búsquedas de precio ya no excluyen ningún objeto por su estado: corrupto, reflejado, santificado y fracturado empiezan todos en «Con o sin», gemas incluidas. Para filtrar, elija Sí o No en las listas de la consulta de precio o del Comercio avanzado y vuelva a buscar."
        },
        {
          "en": "New and experimental: Method 1, in Advanced Crafting. Choose the modifiers you want, and LazyPoe2 tells you the next step, why, its known cost and what to do if it fails. It follows a players' chart: no result is promised, and nothing is done in the game.",
          "fr": "Nouveau et expérimental : la Méthode 1, dans l'Artisanat avancé. Choisissez les modificateurs voulus, et LazyPoe2 vous dit la prochaine étape, pourquoi, son coût connu et quoi faire si elle échoue. Elle suit un schéma de joueurs : aucun résultat n'est promis, et rien n'est fait dans le jeu.",
          "es": "Nuevo y experimental: el Método 1, en la Fabricación avanzada. Elija los modificadores que quiere y LazyPoe2 le dice el siguiente paso, por qué, su coste conocido y qué hacer si falla. Sigue un esquema de jugadores: no se promete ningún resultado y no se hace nada en el juego."
        },
        {
          "en": "Travel to a seller's hideout, removed in 0.3.35, is back as an option, off by default. It uses a part of GGG's site that GGG hasn't documented for other apps, and your account can be sanctioned. Read the warning in Options → Price check before turning it on.",
          "fr": "Le voyage au repaire d'un vendeur, retiré dans la 0.3.35, revient en option, désactivé par défaut. Il utilise une partie du site de GGG que GGG n'a pas documentée pour les autres applications, et votre compte peut être sanctionné. Lisez l'avertissement dans Options → Prix (site d'échange) avant de l'activer.",
          "es": "El viaje a la guarida de un vendedor, eliminado en la 0.3.35, vuelve como opción, desactivado por defecto. Usa una parte del sitio de GGG que GGG no ha documentado para otras aplicaciones, y su cuenta puede ser sancionada. Lea la advertencia en Opciones → Consulta de precio antes de activarlo."
        },
        {
          "en": "Price check: enchantments, instilled passive skills and sockets have their own rows. They are unticked at first: tick one to search for it.",
          "fr": "Recherche de prix : les enchantements, les talents passifs instillés et les châsses ont leurs propres lignes. Elles sont décochées au départ : cochez-en une pour la chercher.",
          "es": "Consulta de precio: los encantamientos, las habilidades pasivas instiladas y los engarces tienen sus propias filas. Empiezan sin marcar: marque una para buscarla."
        },
        {
          "en": "The crafting simulation goes further: Fluxes to the end, a socketed augment replaced by another, more Vaal Orb results, and defences and physical damage recalculated after a quality change.",
          "fr": "La simulation d'artisanat va plus loin : les Flux jusqu'au bout, une amélioration enchâssée remplacée par une autre, plus de résultats de l'Orbe vaal, et les défenses et dégâts physiques recalculés après un changement de qualité.",
          "es": "La simulación de fabricación llega más lejos: los Flujos hasta el final, una mejora engarzada reemplazada por otra, más resultados del Orbe vaal, y las defensas y el daño físico recalculados tras un cambio de calidad."
        },
        {
          "en": "Crafting rules corrected: opposite omens can't be active together, an omen that would do nothing is greyed out with the reason, and a step that can't work is refused with the reason. What isn't established is said.",
          "fr": "Règles d'artisanat corrigées : deux présages opposés ne peuvent plus être actifs ensemble, un présage sans effet est grisé avec la raison, et une étape impossible est refusée avec la raison. Ce qui n'est pas établi est dit.",
          "es": "Reglas de fabricación corregidas: dos augurios opuestos ya no pueden estar activos a la vez, un augurio sin efecto aparece en gris con el motivo, y un paso imposible se rechaza con el motivo. Lo que no está establecido se indica."
        },
        {
          "en": "Bulk exchange offers are sorted by price in every currency poe.ninja knows. When a poe.ninja category doesn't answer, the other prices still show.",
          "fr": "Les offres de l'échange en gros sont triées par prix dans toutes les monnaies connues de poe.ninja. Quand une catégorie de poe.ninja ne répond pas, les autres prix s'affichent quand même.",
          "es": "Las ofertas del intercambio masivo se ordenan por precio en todas las monedas que conoce poe.ninja. Cuando una categoría de poe.ninja no responde, los demás precios se siguen mostrando."
        },
        {
          "en": "Items copied from a French or Spanish game: stack sizes, granted skills and the maximum quality are now read.",
          "fr": "Objets copiés depuis un jeu en français ou en espagnol : la taille des piles, les compétences accordées et la qualité maximale sont maintenant lues.",
          "es": "Objetos copiados desde un juego en francés o en español: ahora se leen el tamaño de las pilas, las habilidades otorgadas y la calidad máxima."
        },
        {
          "en": "The options now describe the /hideout and Send /played commands correctly: one press or click sends one command, once. They stay off by default.",
          "fr": "Les options décrivent maintenant correctement les commandes /hideout et Envoyer /played : un appui ou un clic envoie une commande, une seule fois. Elles restent désactivées par défaut.",
          "es": "Las opciones describen ahora correctamente los comandos /hideout y Enviar /played: una pulsación o un clic envía un comando, una sola vez. Siguen desactivados por defecto."
        },
        {
          "en": "The main window and Options → About show GGG's notice: “This product isn't affiliated with or endorsed by Grinding Gear Games in any way.”",
          "fr": "La fenêtre principale et Options → À propos affichent la mention demandée par GGG : ce produit n'est ni affilié à Grinding Gear Games, ni approuvé par eux, de quelque manière que ce soit.",
          "es": "La ventana principal y Opciones → Acerca de muestran el aviso que pide GGG: este producto no está afiliado a Grinding Gear Games ni respaldado por ellos de ninguna manera."
        }
      ]
    }
  ]
},
{
  "version": "0.3.35",
  "kind": "fixes",
  "title": {
    "en": "Travel to a seller's hideout removed",
    "fr": "Voyage au repaire d'un vendeur retiré",
    "es": "Viaje a la guarida de un vendedor eliminado"
  },
  "sections": [
    {
      "items": [
        {
          "en": "The button that took you to a seller's hideout, in the price check, the exchange sellers and Advanced Trading, is removed: GGG's rules don't allow it. Please update.",
          "fr": "Le bouton qui vous emmenait au repaire d'un vendeur, dans la vérification de prix, la liste des vendeurs de l'échange et l'Échange avancé, est retiré : les règles de GGG ne l'autorisent pas. Merci de mettre à jour.",
          "es": "El botón que lo llevaba a la guarida de un vendedor, en la consulta de precio, la lista de vendedores del intercambio y el Comercio avanzado, se ha eliminado: las reglas de GGG no lo permiten. Actualice, por favor."
        },
        {
          "en": "The trade-site login in the options only served that button: it is removed too. The one saved by an older version is deleted from your PC when LazyPoe2 starts.",
          "fr": "La connexion au site d'échange, dans les options, ne servait qu'à ce bouton : elle est retirée aussi. Celle enregistrée par une ancienne version est supprimée de votre PC au démarrage de LazyPoe2.",
          "es": "La sesión del sitio de comercio, en las opciones, solo servía para ese botón: también se ha eliminado. La que guardó una versión anterior se borra de su PC al iniciar LazyPoe2."
        }
      ]
    }
  ]
},
{
  "version": "0.3.34",
  "kind": "features",
  "title": {
    "en": "Amulet instilling in Advanced Crafting",
    "fr": "Instiller les amulettes dans l'Artisanat avancé",
    "es": "Instilar amuletos en la Fabricación avanzada"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Instil an amulet in Advanced Crafting: search a passive skill by name or effect, and see its three Liquid Emotions, their order and the total price. Or place the emotions and see what they give: 960 passive skills, from GGG's own data.",
          "fr": "Instillez une amulette dans l'Artisanat avancé : cherchez un talent passif par nom ou par effet, et voyez ses trois émotions liquides, leur ordre et le prix total. Ou placez les émotions et voyez ce qu'elles donnent : 960 talents passifs, d'après les données officielles de GGG.",
          "es": "Instile un amuleto en la Fabricación avanzada: busque una habilidad pasiva por nombre o efecto y vea sus tres emociones líquidas, su orden y el precio total. O coloque las emociones y vea qué dan: 960 habilidades pasivas, según los datos oficiales de GGG."
        },
        {
          "en": "The passive skill already on the amulet is read, then replaced in the simulation. No official text confirms that rule, nor says whether a Corrupted amulet can be instilled: LazyPoe2 tells you so.",
          "fr": "Le talent passif déjà présent sur l'amulette est lu, puis remplacé dans la simulation. Aucun texte officiel ne confirme cette règle, ni ne dit si une amulette corrompue peut être instillée : LazyPoe2 vous le signale.",
          "es": "La habilidad pasiva que ya tiene el amuleto se lee y luego se reemplaza en la simulación. Ningún texto oficial confirma esa regla ni dice si un amuleto corrupto se puede instilar: LazyPoe2 se lo indica."
        }
      ]
    }
  ]
},
{
  "version": "0.3.33",
  "kind": "features",
  "title": {
    "en": "Advanced Crafting, Advanced Trading, and saves for both",
    "fr": "Artisanat avancé, Échange avancé, et des sauvegardes pour les deux",
    "es": "Fabricación avanzada, Comercio avanzado y guardado para ambos"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Advanced Crafting: every crafting method, sorted by family, with a search. For your item it says what works and why, the possible results, the omens that change them and the price. Open it with the hammer on an item or in its price check.",
          "fr": "Artisanat avancé : toutes les méthodes d'artisanat, rangées par famille, avec une recherche. Pour votre objet, il dit ce qui marche et pourquoi, les résultats possibles, les présages qui les changent et le prix. Ouvrez-le avec le marteau, sur un objet ou dans sa recherche de prix.",
          "es": "Fabricación avanzada: todos los métodos de fabricación, ordenados por familia, con un buscador. Para su objeto dice qué funciona y por qué, los resultados posibles, los augurios que los cambian y el precio. Ábrala con el martillo, en un objeto o en su búsqueda de precio."
        },
        {
          "en": "Chain the steps on a copy of the item: click the modifier to remove, choose the result, undo, and see the total cost. It is a simulation: nothing is done in the game, you choose the result yourself, and some methods or results can't be simulated. LazyPoe2 then says so.",
          "fr": "Enchaînez les étapes sur une copie de l'objet : cliquez sur le modificateur à retirer, choisissez le résultat, annulez, et voyez le coût total. C'est une simulation : rien n'est fait dans le jeu, vous choisissez vous-même le résultat, et certaines méthodes ou certains résultats ne peuvent pas être simulés. LazyPoe2 le dit alors.",
          "es": "Encadene los pasos en una copia del objeto: haga clic en el modificador que se elimina, elija el resultado, deshaga y vea el coste total. Es una simulación: no se hace nada en el juego, usted mismo elige el resultado, y algunos métodos o resultados no se pueden simular. LazyPoe2 lo indica entonces."
        },
        {
          "en": "Advanced Trading: the filters of the official trade site inside the overlay, with groups of modifiers, free prefixes and suffixes, many sort orders and the bulk exchange. It starts from your item or empty, and searches only when you press Search.",
          "fr": "Échange avancé : les filtres du site d'échange officiel dans l'overlay, avec les groupes de modificateurs, les préfixes et suffixes libres, de nombreux tris et l'échange en gros. Il part de votre objet ou de zéro, et ne cherche que quand vous appuyez sur Rechercher.",
          "es": "Comercio avanzado: los filtros del sitio de comercio oficial dentro del overlay, con grupos de modificadores, prefijos y sufijos libres, muchos órdenes y el intercambio masivo. Empieza desde su objeto o vacío, y solo busca cuando pulsa Buscar."
        },
        {
          "en": "Live search and weighted sums need your login: they open on the official trade site, with the same search. Item and modifier names in Advanced Trading are in English for now.",
          "fr": "La recherche en direct et les sommes pondérées demandent votre connexion : elles s'ouvrent sur le site d'échange officiel, avec la même recherche. Les noms d'objets et de modificateurs de l'Échange avancé sont en anglais pour l'instant.",
          "es": "La búsqueda en vivo y las sumas ponderadas necesitan su sesión: se abren en el sitio de comercio oficial, con la misma búsqueda. Los nombres de objetos y modificadores del Comercio avanzado están en inglés por ahora."
        },
        {
          "en": "Save your crafts and your trades under a name, then open them again later, even without the item. You can rename, replace or delete them. They stay on your PC and go with the settings when you export them.",
          "fr": "Enregistrez vos artisanats et vos recherches sous un nom, puis rouvrez-les plus tard, même sans l'objet. Vous pouvez les renommer, les remplacer ou les supprimer. Ils restent sur votre PC et suivent les réglages quand vous les exportez.",
          "es": "Guarde sus fabricaciones y sus búsquedas con un nombre y ábralas de nuevo más tarde, incluso sin el objeto. Puede renombrarlas, reemplazarlas o eliminarlas. Se quedan en su PC y acompañan a los ajustes cuando los exporta."
        },
        {
          "en": "Two new shortcuts open Advanced Crafting and Advanced Trading directly. They have no key at first: choose yours in Options → Shortcuts.",
          "fr": "Deux nouveaux raccourcis ouvrent directement l'Artisanat avancé et l'Échange avancé. Ils n'ont pas de touche au départ : choisissez la vôtre dans Options → Raccourcis.",
          "es": "Dos atajos nuevos abren directamente la Fabricación avanzada y el Comercio avanzado. Al principio no tienen tecla: elija la suya en Opciones → Atajos."
        },
        {
          "en": "The Amethyst theme now colours its buttons too.",
          "fr": "Le thème Améthyste colore maintenant aussi ses boutons.",
          "es": "El tema Amatista ahora también colorea sus botones."
        },
        {
          "en": "The icons of Mirrors and of Greater and Perfect Orbs show in the prices again.",
          "fr": "Les icônes des Miroirs et des Orbes supérieurs et parfaits s'affichent de nouveau dans les prix.",
          "es": "Los iconos de los Espejos y de los Orbes mayores y perfectos vuelven a verse en los precios."
        }
      ]
    }
  ]
},
{
  "version": "0.3.32",
  "kind": "features",
  "title": {
    "en": "A close button everywhere, safer notes",
    "fr": "Une croix de fermeture partout, des notes mieux protégées",
    "es": "Una × para cerrar en todas partes y notas más seguras"
  },
  "sections": [
    {
      "items": [
        {
          "en": "A close button (×) is now at the top right of the in-game window in every view: item check, price check, currency exchange, map check and screen reading. It works whether the window is pinned or not, and closes only that window.",
          "fr": "Une croix (×) de fermeture est maintenant en haut à droite de la fenêtre en jeu, dans toutes les vues : analyse d'objet, prix, échange de devises, vérification de carte et lecture d'écran. Elle marche que la fenêtre soit épinglée ou non, et ne ferme que cette fenêtre.",
          "es": "Ahora hay una × para cerrar arriba a la derecha de la ventana en el juego, en todas las vistas: revisión de objeto, precio, intercambio de divisas, revisión de mapa y lectura de pantalla. Funciona con la ventana fijada o no, y solo cierra esa ventana."
        },
        {
          "en": "Notepad: deleting a note now asks for confirmation, so a note is no longer lost by a wrong click.",
          "fr": "Bloc-notes : supprimer une note demande maintenant une confirmation, pour ne plus en perdre une par un clic de trop.",
          "es": "Bloc de notas: eliminar una nota ahora pide confirmación, para no perderla por un clic de más."
        },
        {
          "en": "Screen notes stay on the right monitor when you use several.",
          "fr": "Les notes à l'écran restent sur le bon écran quand vous en utilisez plusieurs.",
          "es": "Las notas en pantalla se quedan en el monitor correcto si usa varios."
        },
        {
          "en": "Shortcuts now show and use the letter you really type, on AZERTY, QWERTZ and other keyboards. Your saved shortcuts are converted automatically. \"Reset shortcuts\" now includes the Notepad one.",
          "fr": "Les raccourcis affichent et utilisent maintenant la lettre que vous tapez vraiment, sur les claviers AZERTY, QWERTZ et autres. Vos raccourcis enregistrés sont convertis automatiquement. « Réinitialiser les raccourcis » inclut maintenant celui du Bloc-notes.",
          "es": "Los atajos ahora muestran y usan la letra que usted escribe de verdad, en teclados AZERTY, QWERTZ y otros. Sus atajos guardados se convierten automáticamente. «Restablecer atajos» ahora incluye el del Bloc de notas."
        },
        {
          "en": "Prices are never searched in the wrong league: if the current league isn't known yet, LazyPoe2 says so and asks poe.ninja again.",
          "fr": "Les prix ne sont plus jamais cherchés dans la mauvaise ligue : si la ligue actuelle n'est pas encore connue, LazyPoe2 le dit et redemande à poe.ninja.",
          "es": "Los precios ya no se buscan nunca en la liga equivocada: si la liga actual aún no se conoce, LazyPoe2 lo indica y vuelve a preguntar a poe.ninja."
        },
        {
          "en": "Prices and tiers read on screen disappear as soon as you press a key, click or scroll, and after 10 seconds at most. Press the shortcut again to read the page again.",
          "fr": "Les prix et les tiers lus à l'écran disparaissent dès que vous appuyez sur une touche, cliquez ou faites défiler, et au plus tard après 10 secondes. Appuyez de nouveau sur le raccourci pour relire la page.",
          "es": "Los precios y grados leídos en pantalla desaparecen en cuanto pulse una tecla, haga clic o use la rueda, y a los 10 segundos como máximo. Pulse de nuevo el atajo para volver a leer la página."
        },
        {
          "en": "Wealth keeps the last 200 readings of each league: a new league no longer erases the history of the others.",
          "fr": "Richesse garde les 200 dernières lectures de chaque ligue : une nouvelle ligue n'efface plus l'historique des autres.",
          "es": "Riqueza conserva las últimas 200 lecturas de cada liga: una liga nueva ya no borra el historial de las demás."
        }
      ]
    }
  ]
},
{
  "version": "0.3.31",
  "kind": "features",
  "title": {
    "en": "Clearer icons and note creation",
    "fr": "Icônes et création de notes améliorées",
    "es": "Iconos y creación de notas mejorados"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Lucide icons unify interface actions and navigation. Selected crafting currencies keep their green highlight in Amethyst.",
          "fr": "Les icônes Lucide harmonisent les actions et la navigation. Les devises de fabrication sélectionnées conservent leur surbrillance verte dans Améthyste.",
          "es": "Los iconos Lucide unifican las acciones y la navegación. Las divisas de fabricación seleccionadas conservan el resaltado verde en Amatista."
        },
        {
          "en": "Choose a note’s title, format, task priorities and screen style before saving. New notes start with transparent backgrounds; opacity remains directly accessible. Cancel discards unsaved changes. Existing notes keep their settings.",
          "fr": "Choisissez le titre, le format, les priorités des tâches et le style à l’écran avant de sauvegarder une note. Les nouvelles notes ont un fond transparent ; l’opacité reste directement accessible. Annuler abandonne les modifications non sauvegardées. Les notes existantes conservent leurs réglages.",
          "es": "Elija el título, el formato, las prioridades de las tareas y el estilo en pantalla antes de guardar una nota. Las notas nuevas tienen fondo transparente; la opacidad sigue accesible directamente. Cancelar descarta los cambios sin guardar. Las notas existentes conservan sus ajustes."
        },
        {
          "en": "Updated French and Spanish help for note creation. README screenshots retain their documented simulated-data provenance.",
          "fr": "Aide à la création de notes mise à jour en français et en espagnol. Les captures du README conservent leur provenance documentée avec des données simulées.",
          "es": "Ayuda de creación de notas actualizada en francés y español. Las capturas del README conservan su procedencia documentada con datos simulados."
        }
      ]
    }
  ]
},
{
  "version": "0.3.30",
  "kind": "features",
  "title": {
    "en": "Screen notes and Amethyst",
    "fr": "Notes à l’écran et Améthyste",
    "es": "Notas en pantalla y Amatista"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Screen notes: titles, text, bullets and tasks, custom styles, drag and resize while the main menu has focus; locked notes let clicks pass through. Double-click an unlocked note to edit it in Notepad.",
          "fr": "Notes à l’écran : titres, texte, listes et tâches, styles personnalisés, déplacement et redimensionnement lorsque le menu principal a le focus ; les notes verrouillées laissent passer les clics. Double-cliquez sur une note déverrouillée pour la modifier dans le Bloc-notes.",
          "es": "Notas en pantalla: títulos, texto, listas y tareas, estilos personalizados, movimiento y tamaño con el menú principal enfocado; las notas bloqueadas dejan pasar los clics. Haga doble clic en una nota desbloqueada para editarla en el Bloc de notas."
        },
        {
          "en": "Amethyst and gold is the default theme; Minimal remains available. Windows remember the selected theme from startup, and item title colors extend across the artwork.",
          "fr": "Améthyste et or devient le thème par défaut ; Minimal reste disponible. Les fenêtres reprennent le thème choisi dès le démarrage et les couleurs des titres couvrent toute la texture.",
          "es": "Amatista y oro es el tema por defecto; Minimal sigue disponible. Las ventanas recuerdan el tema desde el inicio y los colores de los títulos cubren toda la textura."
        },
        {
          "en": "Optional quit with Path of Exile 2, disabled by default, with a 10-second delay after the game closes.",
          "fr": "Fermeture facultative avec Path of Exile 2, désactivée par défaut, avec un délai de 10 secondes après la fermeture du jeu.",
          "es": "Cierre opcional con Path of Exile 2, desactivado por defecto, con una espera de 10 segundos tras cerrar el juego."
        },
        {
          "en": "Well of Souls modifier tiers remain available when the last checked item was an omen or currency. New interface texts are translated into French and Spanish.",
          "fr": "Les tiers des modificateurs du Puits des âmes restent disponibles lorsque le dernier objet vérifié était un présage ou une devise. Les nouveaux textes sont traduits en français et en espagnol.",
          "es": "Los niveles de modificadores del Pozo de las Almas siguen disponibles si el último objeto consultado era un presagio o una divisa. Los textos nuevos están traducidos al francés y al español."
        }
      ]
    }
  ]
},
{
  "version": "0.3.29",
  "kind": "features",
  "title": {
    "en": "Wealth, Notepad and Spanish",
    "fr": "Wealth, bloc-notes et espagnol",
    "es": "Wealth, bloc de notas y español"
  },
  "sections": [
    {
      "items": [
        {
          "en": "Wealth: manual Currency stash surveys, local history, sortable tables, totals in divines and divines per hour. Optional Send /played; no automatic game action.",
          "fr": "Wealth : relevés manuels de l’onglet de devises, historique local, tableaux triables, totaux en divines et divines par heure. Envoi /played facultatif ; aucune action automatique en jeu.",
          "es": "Wealth: consultas manuales de la pestaña de divisas, historial local, tablas ordenables, totales en divinas y divinas por hora. Envío /played opcional; ninguna acción automática en el juego."
        },
        {
          "en": "Notepad: local notes with exact copy, editing and deletion, an optional configurable shortcut and a poe.re link. No automatic regex execution or game input.",
          "fr": "Bloc-notes : notes locales avec copie exacte, modification et suppression, raccourci facultatif configurable et lien poe.re. Aucune exécution automatique de regex ni saisie en jeu.",
          "es": "Bloc de notas: notas locales con copia exacta, edición y eliminación, atajo opcional configurable y enlace a poe.re. Sin ejecución automática de regex ni entrada en el juego."
        },
        {
          "en": "Spanish interface and copied-item support, translated crafting choices and previews, and a flag language picker. Spanish has not had native-speaker review; names without an available translation may remain in English.",
          "fr": "Interface et objets copiés en espagnol, choix et aperçus d’artisanat traduits, et sélection de langue par drapeaux. L’espagnol n’a pas été relu par une personne native ; les noms sans traduction disponible peuvent rester en anglais.",
          "es": "Interfaz y objetos copiados en español, opciones y vistas previas de fabricación traducidas y selector de idioma con banderas. El español no ha sido revisado por una persona nativa; los nombres sin traducción disponible pueden seguir en inglés."
        },
        {
          "en": "Options remember their section, scroll and filters locally. Modifier rules are easier to read. Price-check payment currency stays visible, with an optional minimum item level. Relics are supported in price checks and excluded from gear and price scores by default; magic-item searches use the base name.",
          "fr": "Les options mémorisent localement section, défilement et filtres. Les règles de modificateurs sont plus lisibles. La devise de paiement reste visible, avec niveau d’objet minimum facultatif. Les reliques sont reconnues pour les prix et exclues par défaut des scores ; les recherches d’objets magiques utilisent le nom de base.",
          "es": "Las opciones recuerdan localmente la sección, el desplazamiento y los filtros. Las reglas de modificadores son más legibles. La divisa de pago queda visible, con nivel de objeto mínimo opcional. Las reliquias se admiten en consultas de precios y se excluyen de las puntuaciones por defecto; los objetos mágicos se buscan por su base."
        },
        {
          "en": "Stale overlay callbacks are rejected. The initial window focus request was removed. The user reported stability, but a definitive cause or fix for display flashing has not been proved. Wealth returns after a manual /played command settles.",
          "fr": "Les callbacks obsolètes de l’overlay sont rejetés. La demande de focus initial des fenêtres a été supprimée. L’utilisateur rapporte une stabilité observée, sans cause ni correction définitive du flash prouvée. Wealth revient après la commande /played manuelle.",
          "es": "Se rechazan callbacks obsoletos del overlay. Se eliminó la solicitud inicial de foco de las ventanas. El usuario ha observado estabilidad, pero no se ha demostrado una causa ni una solución definitiva para los destellos. Wealth vuelve tras finalizar el comando /played manual."
        }
      ]
    }
  ]
},
  {
    version: "0.3.28",
    kind: "features",
    title: { en: "Crafting previews, currency filters, a steadier overlay", fr: "Aperçus d'artisanat, filtres de devises, un overlay plus stable" },
    sections: [
      {
        heading: { en: "New", fr: "Nouveau" },
        items: [
          {
            en: "Crafting previews for alloys, liquid emotions, quality currencies, catalysts, sockets, augments, Flux and Runeforging, with their limits. Random results are never invented. Part of these new panels is in English only for now.",
            fr: "Aperçus d'artisanat pour les alliages, émotions liquides, devises de qualité, catalyseurs, châsses, augmentations, Flux et Runeforging, avec leurs limites. Les résultats aléatoires ne sont jamais inventés. Une partie de ces nouveaux panneaux est en anglais pour l'instant.",
          },
          {
            en: "Price check: choose the currency of the listings, or hide some currencies (Chance, for example).",
            fr: "Recherche de prix : choisissez la devise des annonces, ou masquez certaines devises (Chance, par exemple).",
          },
          {
            en: "Skill and support gems: a copied gem is searched as a gem, and a gem reward without a reliable price says so instead of showing a Rune's price.",
            fr: "Gemmes de compétence et de soutien : une gemme copiée est cherchée comme une gemme, et une récompense en gemme sans prix fiable l'indique au lieu d'afficher le prix d'une Rune.",
          },
        ],
      },
      {
        heading: { en: "Fixes", fr: "Corrections" },
        items: [
          {
            en: "The overlay closes when the game does, and can no longer come back late: this addresses the flickering or black screen.",
            fr: "L'overlay se ferme avec le jeu et ne peut plus réapparaître en retard : ceci traite le clignotement ou l'écran noir.",
          },
          {
            en: "Screen-read price labels go away when the page changes or the game loses focus. Reading again by itself is removed: press the shortcut for each read.",
            fr: "Les étiquettes de prix de la lecture d'écran disparaissent quand la page change ou que le jeu perd le focus. La relecture automatique est retirée : appuyez sur le raccourci à chaque lecture.",
          },
          {
            en: "The main window closes when you click outside it or return to the game, and stays out of the taskbar (the notification-area icon remains).",
            fr: "La fenêtre principale se ferme quand vous cliquez en dehors ou revenez au jeu, et n'apparaît plus dans la barre des tâches (l'icône de la zone de notification reste).",
          },
          {
            en: "Currency exchange: the offers returned are sorted by their real unit cost.",
            fr: "Échange de devises : les offres reçues sont triées selon leur coût unitaire réel.",
          },
          {
            en: "Instant Buyout listings are recognised correctly.",
            fr: "Les annonces en achat immédiat sont correctement reconnues.",
          },
          {
            en: "A missing price no longer counts as zero or hides the total, and prices from another league are no longer kept.",
            fr: "Un prix manquant ne compte plus pour zéro et ne masque plus le total, et les prix d'une autre ligue ne sont plus conservés.",
          },
          {
            en: "Discontinued omens are no longer offered for new crafts.",
            fr: "Les présages retirés du jeu ne sont plus proposés pour les nouveaux artisanats.",
          },
          {
            en: "A setting that can't be saved shows an error.",
            fr: "Un réglage qui ne peut pas être enregistré affiche une erreur.",
          },
        ],
      },
      {
        heading: { en: "A note from the developer", fr: "Un mot du développeur" },
        items: [
          {
            en: "The Spanish version was among the priorities for this release, along with other features. But a bug introduced by a GitHub PR (the screen flickering or going black) used up all my AI credits to fix, so they are postponed. In future I may keep developing solo and stop taking PRs, unless people donate: fixing the errors other people may introduce costs too many tokens. Thank you for your understanding and your support <3",
            fr: "La version espagnole faisait partie des priorités de cette version, tout comme d'autres fonctionnalités. Mais un bug introduit par une PR GitHub (l'écran qui clignote ou s'éteint) a consommé tous mes crédits d'IA pour le corriger : elles sont donc reportées. À l'avenir, je risque de continuer à développer en solo et de ne plus prendre de PR, sauf si des gens font des dons : corriger les erreurs que d'autres personnes peuvent introduire coûte trop de tokens. Merci pour votre compréhension et votre soutien <3",
          },
        ],
      },
      {
        heading: { en: "Thank you", fr: "Merci" },
        items: [
          {
            en: "Niou7, for the report about gem prices.",
            fr: "Niou7, pour le signalement sur le prix des gemmes.",
          },
          {
            en: "Far0n, for the report about Instant Buyout listings.",
            fr: "Far0n, pour le signalement sur les annonces en achat immédiat.",
          },
          {
            en: "shoko131 and NigelvanDuijvendijk, for the listing currency filters.",
            fr: "shoko131 et NigelvanDuijvendijk, pour les filtres de devises des annonces.",
          },
          {
            en: "thereallordgru, for reporting the order of the exchange offers.",
            fr: "thereallordgru, pour avoir signalé l'ordre des offres d'échange.",
          },
          {
            en: "mschoenbein, for the idea behind the price labels going away with the page.",
            fr: "mschoenbein, pour l'idée à l'origine de la disparition des étiquettes de prix avec la page.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.27",
    kind: "features",
    title: { en: "Clearer comparisons, options your way", fr: "Des comparaisons plus claires, des options à votre goût" },
    sections: [
      {
        heading: { en: "New", fr: "Nouveau" },
        items: [
          {
            en: "Compare with my gear: the effects gained, lost and changed are listed, and the totals show the detail of each resistance and of the elemental DPS (fire, cold, lightning).",
            fr: "Comparaison avec votre équipement : les effets gagnés, perdus et modifiés sont listés, et les totaux donnent le détail de chaque résistance et du DPS élémentaire (feu, froid, foudre).",
          },
          {
            en: "Options: choose which sections are shown with \"Customize sections\". Hidden sections keep working.",
            fr: "Options : choisissez les rubriques affichées avec « Personnaliser les rubriques ». Les rubriques masquées restent actives.",
          },
          {
            en: "Passives an item allocates (Distorted Amulet, anointments) are shown, and the Distorted Amulet's can be searched in the price check.",
            fr: "Les passifs alloués par un objet (Distorted Amulet, onctions) sont affichés, et ceux de la Distorted Amulet peuvent être cherchés dans la recherche de prix.",
          },
          {
            en: "Hover an underlined damage type in a modifier to read what it means.",
            fr: "Survolez un type de dégâts souligné dans un modificateur pour lire sa définition.",
          },
          {
            en: "The title bar shows the version: click it to read the release notes again.",
            fr: "La barre de titre affiche la version : cliquez dessus pour relire les nouveautés.",
          },
        ],
      },
      {
        heading: { en: "Fixes", fr: "Corrections" },
        items: [
          {
            en: "Shortcuts no longer stop responding until a restart.",
            fr: "Les raccourcis ne cessent plus de répondre jusqu'au redémarrage.",
          },
          {
            en: "Two settings changed at almost the same time no longer overwrite each other.",
            fr: "Deux réglages modifiés presque en même temps ne s'écrasent plus.",
          },
          {
            en: "Security: each window only has the permissions it uses, and the app only loads content from the sources it needs.",
            fr: "Sécurité : chaque fenêtre n'a que les permissions qu'elle utilise, et l'application ne charge que du contenu des sources dont elle a besoin.",
          },
        ],
      },
      {
        heading: { en: "Thank you", fr: "Merci" },
        items: [
          {
            en: "Thank you to our contributor FreeBarbie for reviewing the code! Four points from this review are addressed in this version: shortcuts that could stop responding until a restart, settings that could overwrite each other, separate permissions for each window, and a content security policy.",
            fr: "Merci à notre contributeur FreeBarbie pour sa relecture du code ! Quatre points de cette relecture sont traités dans cette version : des raccourcis qui pouvaient ne plus répondre jusqu'au redémarrage, des réglages qui pouvaient s'écraser entre eux, des permissions séparées pour chaque fenêtre et une politique de sécurité du contenu.",
          },
          {
            en: "A big thank you to KingDJoshy for contributing some Claude credits <3",
            fr: "Un grand merci à KingDJoshy pour avoir offert des crédits Claude <3",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.26",
    kind: "fixes",
    title: { en: "Price check fix", fr: "Correction de la recherche de prix" },
    sections: [
      {
        items: [
          {
            en: "Price check: checking a new item while the previous one's prices were still loading showed an error (\"reading 'listings'\") and searched nothing. The new item's search now replaces the running one, and late replies for the previous item are ignored.",
            fr: "Recherche de prix : vérifier un nouvel objet pendant que les prix du précédent chargeaient encore affichait une erreur (« reading 'listings' ») sans rien chercher. La recherche du nouvel objet remplace maintenant celle en cours, et les réponses en retard pour l'objet précédent sont ignorées.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.25",
    kind: "fixes",
    title: { en: "Safer profile imports and trade login", fr: "Import de profils et connexion au trade plus sûrs" },
    sections: [
      {
        items: [
          {
            en: "Importing a profiles file now only adds profiles: it can no longer change your trade-site login.",
            fr: "Importer un fichier de profils ajoute seulement des profils : il ne peut plus modifier votre connexion au site de trade.",
          },
          {
            en: "Trade-site login: a failed save keeps the login saved before, and removing it reports an error instead of failing silently.",
            fr: "Connexion au site de trade : un enregistrement qui échoue garde la connexion précédente, et sa suppression affiche une erreur au lieu d'échouer sans rien dire.",
          },
          {
            en: "The log file stays small during long sessions.",
            fr: "Le fichier journal reste petit pendant les longues sessions.",
          },
          {
            en: "Thanks to mschoenbein for these fixes.",
            fr: "Merci à mschoenbein pour ces corrections.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.24",
    kind: "features",
    title: { en: "Well of Souls tiers on screen, omen costs, rarity filter", fr: "Tiers du Puits des âmes à l'écran, coût des omens, filtre de rareté" },
    sections: [
      {
        items: [
          {
            en: "Well of Souls: press the screen read key to see the tier of each of the three options beside it on screen. No need to check the item first: LazyPoe2 reads its base on screen.",
            fr: "Puits des âmes : avec le raccourci de lecture d'écran, le tier de chacun des trois choix s'affiche à côté sur l'écran. Plus besoin de vérifier l'objet avant : LazyPoe2 lit sa base à l'écran.",
          },
          {
            en: "Unrevealed Desecrated modifier: with Abyssal bones picked, the item lists what the Well of Souls can offer in that slot.",
            fr: "Modificateur profané non révélé : avec les Os abyssaux sélectionnés, l'objet liste ce que le Puits des âmes peut proposer pour cet emplacement.",
          },
          {
            en: "Omens: each ticked omen shows its price, with the total cost of the currency and its omens.",
            fr: "Omens : chaque omen coché affiche son prix, avec le coût total de l'orbe et de ses omens.",
          },
          {
            en: "Screen read prices: the most expensive line of a list stands out (on or off, and its colour, in Options → Experimental).",
            fr: "Prix lus à l'écran : la ligne la plus chère d'une liste est mise en valeur (activable, couleur au choix dans Options → Experimental).",
          },
          {
            en: "Price check: a Rarity menu, as on the trade site. No rarity filter by default; an option can start from the item's own rarity.",
            fr: "Recherche de prix : un menu Rareté, comme sur le site de trade. Pas de filtre par défaut ; une option permet de partir de la rareté de l'objet.",
          },
          {
            en: "Tablets can be left out of the gear score and the price check, and are by default.",
            fr: "Les Tablettes peuvent être exclues du score d'équipement et de la recherche de prix, et le sont par défaut.",
          },
          {
            en: "Options: the search bar stays at the top while you scroll, and long pages scroll more smoothly.",
            fr: "Options : la barre de recherche reste en haut pendant le défilement, et les longues pages défilent plus vite.",
          },
          {
            en: "Fixed: the price check found nothing for some uniques (Sanguine Diviner); holding the shortcut key after a check no longer moves your character; the Abyssal lords' omens are hidden where they can't work.",
            fr: "Corrigé : la recherche de prix ne trouvait rien pour certains uniques (Sanguine Diviner) ; garder la touche du raccourci enfoncée ne fait plus bouger le personnage ; les omens des seigneurs abyssaux sont masqués là où ils ne marchent pas.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.23",
    kind: "fixes",
    title: { en: "Patch 1.0.0c: renamed reforging materials", fr: "Patch 1.0.0c : matériaux de reforge renommés" },
    sections: [
      {
        items: [
          {
            en: "Reforging shows the upgrading materials under their new names: Sanguar Resin (weapons), Sanguar Thread (armour and belts) and Sanguar Oil (jewellery), with their icons and prices.",
            fr: "Le reforgeage affiche les matériaux d'amélioration sous leurs nouveaux noms : Sanguar Resin (armes), Sanguar Thread (armures et ceintures) et Sanguar Oil (bijoux), avec leurs icônes et leurs prix.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.22",
    kind: "fixes",
    title: { en: "Coins left out in the price check", fr: "Pièces exclues dans le price check" },
    sections: [
      {
        items: [
          {
            en: "Prospero's Coins left out of the price check are no longer scored or dimmed there (the game names their type in the singular).",
            fr: "Les pièces de Prospero exclues du price check n'y sont plus notées ni grisées (le jeu nomme leur type au singulier).",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.21",
    kind: "features",
    title: { en: "Weapon sets, and fixes", fr: "Sets d'armes, et corrections" },
    sections: [
      {
        items: [
          {
            en: "My gear has the game's two weapon sets, a main hand and an off hand each. \"This is my gear…\" asks where you wear the item (weapons and rings).",
            fr: "Mon équipement a les deux sets d'armes du jeu, avec une main droite et une main gauche chacun. « C'est mon équipement… » demande où vous portez l'objet (armes et anneaux).",
          },
          {
            en: "Options → Item check → My saved gear: only the weapon set in use counts (swap it there, as in game), or both sets.",
            fr: "Options → Contrôle d'objet → Mon équipement enregistré : seul le set d'armes utilisé compte (changez-en là, comme en jeu), ou les deux sets.",
          },
          {
            en: "Coins (Prospero's Coin) can be left out of the gear score and the price check's colours, and are by default.",
            fr: "Les pièces (Pièce de Prospero) peuvent être exclues du score d'équipement et des couleurs du price check, et le sont par défaut.",
          },
          {
            en: "The overlay's \"possible mods are hidden\" line opens the options on that setting.",
            fr: "La ligne « mods possibles masqués » de l'overlay ouvre les options sur ce réglage.",
          },
          {
            en: "An item copied in game no longer closes the options in the main window, and the main window comes back unpinned after you close it.",
            fr: "Un objet copié en jeu ne ferme plus les options de la fenêtre principale, et celle-ci revient désépinglée après sa fermeture.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.20",
    kind: "features",
    title: { en: "Your total gear score, item types left out, two weapon slots", fr: "Score total, types d'objets exclus, deux emplacements d'arme" },
    sections: [
      {
        items: [
          {
            en: "Options → Item check → My saved gear shows each item's gear score and your total gear score.",
            fr: "Options → Contrôle d'objet → Mon équipement enregistré affiche le score de chaque objet et votre score d'équipement total.",
          },
          {
            en: "The gear score is an endgame feature: while levelling, almost everything shows as \"Bad gear\", which doesn't mean it is. The options now say so; turn it off while levelling if it gets in your way.",
            fr: "Le score d'équipement est une fonction de fin de jeu : pendant le leveling, presque tout est marqué « mauvais équipement », ce qui ne veut pas dire qu'il l'est. Les options le précisent désormais ; désactivez-le pendant le leveling s'il vous gêne.",
          },
          {
            en: "One-handed weapons have two gear slots, for dual wielding. An item you already saved says so, without Compare or Replace.",
            fr: "Les armes à une main ont deux emplacements, pour le double maniement. Un objet déjà enregistré l'indique, sans Comparer ni Remplacer.",
          },
          {
            en: "Choose which item types count: Options → Item check → Item types left out, one column for the gear score and one for the price check's colours (flasks and charms, for example). Uniques, charms and flasks are left out of both by default.",
            fr: "Choisissez quels types d'objets comptent : Options → Contrôle d'objet → Types d'objets exclus, une colonne pour le score d'équipement et une pour les couleurs du price check (les flacons et les charmes, par exemple). Les uniques, charmes et flacons sont exclus des deux par défaut.",
          },
          {
            en: "Tooltips no longer cover the line you hover in a small overlay: they shrink to fit beside it.",
            fr: "Les info-bulles ne recouvrent plus la ligne survolée dans un petit overlay : elles se réduisent pour tenir à côté.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.19",
    kind: "features",
    title: { en: "Gear score, and compare with your own gear", fr: "Score d'équipement, et comparaison avec votre équipement" },
    sections: [
      {
        heading: { en: "Gear score", fr: "Score d'équipement" },
        items: [
          {
            en: "Every item gets a gear score: each modifier's tier is worth points (100 for T1, 90 for T2, 80 for T3…), added up at the top of the item with a verdict: Bad, Good or Awesome gear.",
            fr: "Chaque objet a un score d'équipement : le tier de chaque modificateur vaut des points (100 pour T1, 90 pour T2, 80 pour T3…), additionnés en haut de l'objet avec un verdict : mauvais, bon ou excellent équipement.",
          },
          {
            en: "Change any modifier's points in Options → Item check, or by clicking its tier in the overlay (\"pts\", or each tier by hand; 0 to ignore it). The verdicts' names, colours and score ranges are yours to set too.",
            fr: "Changez les points de n'importe quel modificateur dans Options → Contrôle d'objet, ou en cliquant sur son tier dans l'overlay (« pts », ou chaque tier à la main ; 0 pour l'ignorer). Les noms, couleurs et plages de score des verdicts se règlent aussi.",
          },
          {
            en: "The price check scores every listing, in its verdict's colour: each verdict's listings can be highlighted, normal or dimmed. Open a listing to see each line's points.",
            fr: "Le price check note chaque annonce, dans la couleur de son verdict : les annonces de chaque verdict peuvent être surlignées, normales ou grisées. Dépliez une annonce pour voir les points de chaque ligne.",
          },
          {
            en: "The overlay's title bar or border can take the colour of the verdict, or of the item's most frequent tier mark (★ ⚠ ⛔).",
            fr: "La barre de titre ou la bordure de l'overlay peut prendre la couleur du verdict, ou de la marque de tier la plus fréquente de l'objet (★ ⚠ ⛔).",
          },
        ],
      },
      {
        heading: { en: "Compare with your gear", fr: "Comparer avec votre équipement" },
        items: [
          {
            en: "Copy your own item in game and click \"This is my gear\": other items of that slot get a Compare button, side by side with yours (gear score, defences, damage, totals). Rings have three slots.",
            fr: "Copiez votre propre objet en jeu et cliquez sur « C'est mon équipement » : les autres objets de cet emplacement ont un bouton Comparer, côte à côte avec le vôtre (score, défenses, dégâts, totaux). Les anneaux ont trois emplacements.",
          },
          {
            en: "Your gear is saved by hand only: reading what your character wears from the game would break GGG's rules. The saved items are listed in the options, each removable. An optional shortcut opens the comparison.",
            fr: "Votre équipement s'enregistre uniquement à la main : lire ce que porte votre personnage depuis le jeu enfreindrait les règles de GGG. Les objets enregistrés sont listés dans les options, chacun supprimable. Un raccourci optionnel ouvre la comparaison.",
          },
        ],
      },
      {
        heading: { en: "Also", fr: "Aussi" },
        items: [
          {
            en: "Uniques show their own modifiers instead of empty prefixes and suffixes.",
            fr: "Les uniques affichent leurs propres modificateurs au lieu de préfixes et suffixes vides.",
          },
          {
            en: "In the price check, hovering a modifier lists every tier of it, as in the item view.",
            fr: "Dans le price check, survoler un modificateur liste tous ses tiers, comme dans la fiche de l'objet.",
          },
          {
            en: "Options → Item check: \"Default points\" and \"Clear all\", each asking first.",
            fr: "Options → Contrôle d'objet : « Points par défaut » et « Tout effacer », chacun avec une confirmation.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.18",
    kind: "features",
    title: { en: "Find the author in game", fr: "Retrouver l'auteur en jeu" },
    sections: [
      {
        items: [
          {
            en: "Options → About shows the author's in-game name (CIDGENO#0748), with a button to copy it for a whisper or a friend request.",
            fr: "Options → À propos affiche le pseudo en jeu de l'auteur (CIDGENO#0748), avec un bouton pour le copier dans un message ou une demande d'ami.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.17",
    kind: "features",
    title: { en: "Prices that follow the page, a poe.ninja link", fr: "Des prix qui suivent la page, un lien poe.ninja" },
    sections: [
      {
        heading: { en: "Screen read (experimental)", fr: "Lecture d'écran (expérimentale)" },
        items: [
          {
            en: "The price labels follow the list: a new page (stash tab, tome) is read again by itself, every 2 s or as soon as it changes (Options → Experimental). A green \"OCR ON\" dot shows it running; everything stops once the list is closed.",
            fr: "Les étiquettes de prix suivent la liste : une nouvelle page (onglet du coffre, tome) est relue toute seule, toutes les 2 s ou dès qu'elle change (Options → Expérimental). Un point vert « OCR ON » montre qu'elle tourne ; tout s'arrête quand la liste est fermée.",
          },
          {
            en: "Uncut gems and fluxes get the price of their own level; levels poe.ninja doesn't list say \"no price\". Names read elsewhere on screen (the minimap) no longer get a price, and labels no longer blink.",
            fr: "Les gemmes taillées et les flux ont le prix de leur propre niveau ; les niveaux absents de poe.ninja disent « pas de prix ». Les noms lus ailleurs à l'écran (la mini-carte) n'ont plus de prix, et les étiquettes ne clignotent plus.",
          },
        ],
      },
      {
        heading: { en: "Price check", fr: "Price check" },
        items: [
          {
            en: "\"Price on poe.ninja\" opens the item's page on poe.ninja, in your league.",
            fr: "« Price on poe.ninja » ouvre la page de l'objet sur poe.ninja, dans votre ligue.",
          },
          {
            en: "Negative values keep their minus (\"-13% to Cold Resistance\" was searched as 13 and added to the resistance total).",
            fr: "Les valeurs négatives gardent leur signe (« -13% to Cold Resistance » était cherché comme 13 et ajouté au total des résistances).",
          },
        ],
      },
      {
        heading: { en: "Options", fr: "Options" },
        items: [
          {
            en: "The search goes from one result to the next (arrows, Enter), with a button per section found.",
            fr: "La recherche passe d'un résultat à l'autre (flèches, Entrée), avec un bouton par section trouvée.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.16",
    kind: "features",
    title: { en: "A help page, a search in the options", fr: "Une page d'aide, une recherche dans les options" },
    sections: [
      {
        heading: { en: "New", fr: "Nouveautés" },
        items: [
          {
            en: "A ? button, in the title bar and on the overlay, opens a help page: how to use each feature, step by step.",
            fr: "Un bouton ?, dans la barre de titre et sur l'overlay, ouvre une page d'aide : comment utiliser chaque fonction, pas à pas.",
          },
          {
            en: "A search box at the top of the options finds a setting by its name or description.",
            fr: "Une zone de recherche en haut des options retrouve un réglage par son nom ou sa description.",
          },
          {
            en: "Currency bar: one currency at a time by default (clicking one unticks the other); an option keeps several at once.",
            fr: "Barre des monnaies : une monnaie à la fois par défaut (en cliquer une décoche l'autre) ; une option garde plusieurs à la fois.",
          },
          {
            en: "An option turns off the strike-through on the modifiers a currency would remove: they are only coloured.",
            fr: "Une option enlève le trait sur les modificateurs qu'une monnaie retirerait : ils sont seulement colorés.",
          },
        ],
      },
      {
        heading: { en: "Fixes", fr: "Corrections" },
        items: [
          {
            en: "Values can be typed in the overlay's boxes (price check), not only changed with the arrows.",
            fr: "Les valeurs se tapent au clavier dans les cases de l'overlay (price check), plus seulement avec les flèches.",
          },
          {
            en: "Back from the options opened from the overlay shows the overlay again; currencies show their price in the main window.",
            fr: "Revenir des options ouvertes depuis l'overlay réaffiche l'overlay ; les monnaies affichent leur prix dans la fenêtre principale.",
          },
          {
            en: "Go to hideout (F5): the chat no longer flashes on screen.",
            fr: "Aller au hideout (F5) : le chat ne s'affiche plus à l'écran.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.15",
    kind: "features",
    title: { en: "A clearer help, better screen reads", fr: "Une aide plus claire, de meilleures lectures d'écran" },
    sections: [
      {
        heading: { en: "Main window", fr: "Fenêtre principale" },
        items: [
          {
            en: "The help lists every feature with its shortcut, as set in your options; a feature without a key links to the options.",
            fr: "L'aide liste chaque fonction avec son raccourci, tel que réglé dans vos options ; une fonction sans touche renvoie aux options.",
          },
        ],
      },
      {
        heading: { en: "Screen read (experimental)", fr: "Lecture d'écran (expérimentale)" },
        items: [
          {
            en: "The screen is read twice, enlarged and as it is: lines the OCR missed once are found (a Thane rune on the Runeshape tome).",
            fr: "L'écran est lu deux fois, agrandi et tel quel : les lignes ratées une fois par l'OCR sont retrouvées (une rune Thane du Runeshape tome).",
          },
          {
            en: "Greater Exalted Orbs are priced as such, no longer as Exalted Orbs; names the OCR splits or joins are found.",
            fr: "Les Greater Exalted Orbs ont leur propre prix, plus celui de l'Exalted Orb ; les noms coupés ou collés par l'OCR sont retrouvés.",
          },
          {
            en: "Rewards without a price (named skill and support gems) get a greyed \"no price\" label, and a note says the OCR is experimental.",
            fr: "Les récompenses sans prix (gemmes de compétence et de soutien nommées) ont une étiquette grise « pas de prix », et une note rappelle que l'OCR est expérimental.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.14",
    kind: "features",
    title: { en: "Reforging: Forgemarks and Bloodvials", fr: "Reforgeage : Forgemarks et Bloodvials" },
    sections: [
      {
        heading: { en: "Currencies", fr: "Monnaies" },
        items: [
          {
            en: "A new Reforging icon in the currency bar groups the Conquerors of Wraeclast materials: only the ones your item can use show, Forgemark, Greater (level 35+), Perfect (level 50+), Upgrading (items of level 35 or less) and Bloodmark.",
            fr: "Une nouvelle icône Reforgeage dans la barre des monnaies regroupe les matériaux de Conquerors of Wraeclast : seuls ceux utilisables sur votre objet s'affichent, Forgemark, Greater (niveau 35+), Perfect (niveau 50+), Amélioration (objets de niveau 35 ou moins) et Bloodmark.",
          },
          {
            en: "See the modifiers you can mark and what reforging can turn them into: the item's usual pool for Forgemarks (a prefix stays a prefix), the exclusive Bloodforged modifiers of your item type for a Bloodmark (a suffix, one per item).",
            fr: "Voyez les modificateurs que vous pouvez marquer et ce que le reforgeage peut en faire : le pool habituel de l'objet pour les Forgemarks (un préfixe reste un préfixe), les modificateurs Bloodforged exclusifs de votre type d'objet pour un Bloodmark (un suffixe, un par objet).",
          },
        ],
      },
      {
        heading: { en: "Fixes", fr: "Corrections" },
        items: [
          {
            en: "The overlay no longer closes when picking a currency version makes it smaller under the cursor.",
            fr: "L'overlay ne se ferme plus quand le choix d'une version de monnaie le rétrécit sous le curseur.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.13",
    kind: "features",
    title: { en: "Map check, item check and build profiles", fr: "Vérif. de carte, vérif. des objets et profils de build" },
    sections: [
      {
        heading: { en: "Map check", fr: "Vérif. de carte" },
        items: [
          {
            en: "A waystone or tablet copied with the mod check shortcut opens on its map check: click a modifier to mark it ⛔ brick (can't run it), ⚠ dangerous or ★ wanted, and the banner says if the map is safe for your build.",
            fr: "Une pierre de passage ou une tablette copiée avec le raccourci de vérif. des mods s'ouvre sur sa vérif. de carte : cliquez sur un modificateur pour le marquer ⛔ bloquant (impossible à faire), ⚠ dangereux ou ★ voulu, et le bandeau dit si la carte est sûre pour votre build.",
          },
        ],
      },
      {
        heading: { en: "Item check", fr: "Vérif. des objets" },
        items: [
          {
            en: "Mark the tiers you want on each modifier, ★ green, ⚠ orange or ⛔ red, with tier ranges or every tier: the overlay colours your item's modifiers and sums them up. Click a modifier in the overlay to set its rule, for every item or only that item type.",
            fr: "Marquez les tiers voulus pour chaque modificateur, ★ vert, ⚠ orange ou ⛔ rouge, avec des plages de tiers ou tous les tiers : l'overlay colore les modificateurs de votre objet et en fait le résumé. Cliquez sur un modificateur dans l'overlay pour régler sa règle, pour tous les objets ou seulement ce type d'objet.",
          },
          {
            en: "Rules can be global, global with exceptions by item type, or by item type only: your choice, in Options → Item check.",
            fr: "Les règles peuvent être globales, globales avec des exceptions par type d'objet, ou par type d'objet seulement : à vous de choisir, dans Options → Vérif. des objets.",
          },
        ],
      },
      {
        items: [
          {
            en: "Build profiles: one per character, each with its own map marks and item rules.",
            fr: "Profils de build : un par personnage, chacun avec ses marques de cartes et ses règles d'objets.",
          },
          {
            en: "Options → Backup: export and import your settings, or share only your build profiles. Personal data (POESESSID, account name) is left out unless you choose otherwise.",
            fr: "Options → Sauvegarde : exportez et importez vos réglages, ou partagez seulement vos profils de build. Les données personnelles (POESESSID, nom de compte) restent hors du fichier sauf si vous choisissez le contraire.",
          },
          {
            en: "Tooltips no longer cover the text you are pointing at.",
            fr: "Les info-bulles ne recouvrent plus le texte que vous pointez.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.12",
    kind: "features",
    title: { en: "Better price checks", fr: "Des recherches de prix plus justes" },
    sections: [
      {
        items: [
          {
            en: "Attack speed and accuracy on gloves, helmets and other armour are searched as they are on the trade site: these searches used to find nothing.",
            fr: "La vitesse d'attaque et la précision sur les gants, casques et autres armures sont recherchées comme sur le site d'échange : ces recherches ne trouvaient rien.",
          },
          {
            en: "Runes in sockets that add accuracy or attack speed to a weapon, or defences to armour, are searched correctly too.",
            fr: "Les runes en châsse qui ajoutent précision ou vitesse d'attaque à une arme, ou des défenses à une armure, sont aussi recherchées correctement.",
          },
          {
            en: "New \"Requires level … or less\" box in the price check, for levelling gear: it starts at the item's level, and you can change it.",
            fr: "Nouvelle case « Niveau requis … ou moins » dans la recherche de prix, pour l'équipement de leveling : elle part du niveau de l'objet, et vous pouvez le changer.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.11",
    kind: "features",
    title: { en: "Read the screen (experimental)", fr: "Lire l'écran (expérimental)" },
    intro: {
      en: "Press Alt + B for what can't be copied. LazyPoe2 reads the screen with Windows' text recognition, only when you press the key, and sends nothing to the game. Turn it off in Options → Experimental.",
      fr: "Appuyez sur Alt + B pour ce qui ne peut pas être copié. LazyPoe2 lit l'écran avec la reconnaissance de texte de Windows, seulement quand vous appuyez sur la touche, et n'envoie rien au jeu. Désactivable dans Options → Expérimental.",
    },
    sections: [
      {
        items: [
          {
            en: "Runeshape tome: the price of each rune (poe.ninja) beside its line, over the game, until you close the tome.",
            fr: "Tome Runeshape : le prix de chaque rune (poe.ninja) à côté de sa ligne, par-dessus le jeu, jusqu'à ce que vous fermiez le tome.",
          },
          {
            en: "Well of Souls: the tier of each option offered, for the last item you checked.",
            fr: "Puits des âmes : le tier de chaque choix proposé, pour le dernier objet vérifié.",
          },
          {
            en: "Abyssal bones: the lords' modifiers are listed whatever the item level, as the game offers them.",
            fr: "Os abyssaux : les modificateurs des seigneurs sont listés quel que soit le niveau de l'objet, comme le jeu les propose.",
          },
          {
            en: "What's new shows the last 10 updates, with a link to all of them on GitHub. \"Mod check (stays open)\" no longer has a default key: set one in Options → Shortcuts.",
            fr: "Les nouveautés montrent les 10 dernières mises à jour, avec un lien vers toutes sur GitHub. « Vérif. des mods (reste ouvert) » n'a plus de touche par défaut : choisissez-en une dans Options → Raccourcis.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.10",
    kind: "features",
    title: { en: "Clearer crafting overlay", fr: "Un overlay de craft plus clair" },
    sections: [
      {
        items: [
          {
            en: "Fractured modifiers show in gold with a \"Fractured\" badge: no currency can remove them, which is why they're left out of the removal chances.",
            fr: "Les modificateurs fracturés s'affichent en doré avec un badge « Fracturé » : aucune monnaie ne peut les retirer, c'est pourquoi ils ne comptent pas dans les chances de retrait.",
          },
          {
            en: "Clicking a currency in the bar always shows what it can add, even with the possible mods hidden in the options (Abyssal bones included).",
            fr: "Cliquer sur une monnaie dans la barre affiche toujours ce qu'elle peut ajouter, même avec les mods possibles masqués dans les options (os abyssaux compris).",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.9",
    kind: "features",
    title: { en: "See the listed items", fr: "Voir les objets en vente" },
    sections: [
      {
        items: [
          {
            en: "In the price check, the eye button next to a listing shows its item under the row: properties, implicit, and modifiers with their tiers.",
            fr: "Dans le price check, le bouton œil à côté d'une annonce affiche son objet sous la ligne : propriétés, implicite, et modificateurs avec leurs tiers.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.8",
    kind: "fixes",
    title: { en: "More accurate price check values", fr: "Des valeurs de price check plus justes" },
    sections: [
      {
        items: [
          {
            en: "Defences and Physical DPS at 20% quality now match the trade site: they were up to 5% too low on items with less quality.",
            fr: "Les défenses et le DPS physique à 20 % de qualité correspondent maintenant au site d'échange : ils étaient jusqu'à 5 % trop bas sur les objets avec moins de qualité.",
          },
          {
            en: "Those values show an \"at 20% quality\" badge, with the item's current value next to it.",
            fr: "Ces valeurs affichent un badge « à 20 % qual. », avec la valeur actuelle de l'objet à côté.",
          },
          {
            en: "Total Life and total Mana count Strength and Intelligence like the trade site: 2 Life per Strength, 2 Mana per Intelligence.",
            fr: "La Vie et le Mana totaux comptent la Force et l'Intelligence comme le site d'échange : 2 de Vie par Force, 2 de Mana par Intelligence.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.7",
    kind: "features",
    title: { en: "Softer price check bars", fr: "Des barres de price check plus discrètes" },
    sections: [
      {
        items: [
          {
            en: "The price check's value bars are thinner and a softer green.",
            fr: "Les barres de valeur du price check sont plus fines, dans un vert plus doux.",
          },
          {
            en: "Choose their colour in Options → Overlay, with the text colours.",
            fr: "Choisissez leur couleur dans Options → Overlay, avec les couleurs de texte.",
          },
        ],
      },
    ],
  },
  {
    version: "0.3.6",
    kind: "features",
    title: { en: "Price check is here", fr: "Le price check est arrivé" },
    intro: {
      en: "LazyPoe2 now prices your items right in the game, from the official trade site and poe.ninja.",
      fr: "LazyPoe2 estime maintenant le prix de vos objets directement en jeu, avec le site d'échange officiel et poe.ninja.",
    },
    sections: [
      {
        heading: { en: "How it works", fr: "Comment ça marche" },
        items: [
          {
            en: "Hover an item and press Alt + F: the overlay lists its defences, DPS, totals and modifiers, each with its tier.",
            fr: "Survolez un objet et appuyez sur Alt + F : l'overlay liste ses défenses, son DPS, ses totaux et ses modificateurs, chacun avec son tier.",
          },
          {
            en: "Its best modifiers are already ticked (T1 to T2 by default). Tick, untick, move a slider or type a value, then Search prices: the cheapest offers appear below.",
            fr: "Ses meilleurs modificateurs sont déjà cochés (T1 à T2 par défaut). Cochez, décochez, déplacez un curseur ou tapez une valeur, puis Search prices : les offres les moins chères s'affichent dessous.",
          },
          {
            en: "Similar, Exact, Base only or Tick all in one click. Trade site ↗ (or Alt + T) opens the same search on pathofexile.com.",
            fr: "Similar, Exact, Base only ou Tout cocher en un clic. Trade site ↗ (ou Alt + T) ouvre la même recherche sur pathofexile.com.",
          },
        ],
      },
      {
        heading: { en: "Currency, uniques and more", fr: "Monnaie, uniques et le reste" },
        items: [
          {
            en: "Currency, essences, runes, soul cores, fragments…: Alt + V shows the poe.ninja price, its last 7 days and the volume traded. Alt + F also lists the exchange's sellers.",
            fr: "Monnaie, essences, runes, soul cores, fragments… : Alt + V montre le prix poe.ninja, ses 7 derniers jours et le volume échangé. Alt + F liste aussi les vendeurs de l'échange.",
          },
          {
            en: "Uniques: the lines whose value was rolled are ticked, and runes and granted skills are listed.",
            fr: "Uniques : les lignes dont la valeur a été tirée sont cochées, les runes et les compétences conférées sont listées.",
          },
          {
            en: "Optional: add your trade-site login in Options to travel to a seller's hideout with the house button. Your own listings are hidden.",
            fr: "En option : ajoutez votre connexion au site d'échange dans les Options pour aller au repaire d'un vendeur avec le bouton maison. Vos propres annonces sont masquées.",
          },
        ],
      },
      {
        heading: { en: "Make it yours", fr: "À votre goût" },
        items: [
          {
            en: "Options → Price check: the tiers ticked, totals or modifiers, the totals always ticked, the listings searched.",
            fr: "Options → Price check : les tiers cochés, totaux ou modificateurs, les totaux toujours cochés, les annonces cherchées.",
          },
          {
            en: "Also new: an alternate key for every shortcut, and a pin that keeps the main window above the game. The item copy now works on every item.",
            fr: "Aussi : une touche alternative pour chaque raccourci, et une punaise qui garde la fenêtre principale au-dessus du jeu. La copie d'objet marche maintenant sur tous les objets.",
          },
        ],
      },
    ],
  },
];

/** "0.3.6-beta.1" → [0, 3, 6]. */
function numbers(version: string): number[] {
  return version.split("-")[0].split(".").map((n) => Number(n) || 0);
}

function compare(a: string, b: string): number {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** The notes of the releases after `lastSeen`, up to `current`, newest first. */
/** Every release's notes on GitHub, for the older ones. */
export const RELEASES_URL = "https://github.com/WhisCatz/DabloonPoe/releases";

/** The last `count` releases up to the running one, newest first. */
export function recentNotes(current: string, count = 10, notes = RELEASE_NOTES): ReleaseNotes[] {
  return notes.filter((n) => compare(n.version, current) <= 0).slice(0, count);
}

export function unseenNotes(lastSeen: string, current: string, notes = RELEASE_NOTES): ReleaseNotes[] {
  return notes.filter((n) => compare(n.version, current) <= 0 && (!lastSeen || compare(n.version, lastSeen) > 0));
}
