# Checkpoint v1 Csomag: Rendszerterv, Architektúra és Verifikált Specifikáció

Ez a dokumentum a **Stream & Stones** rendszer kőbe vésett referenciapontja és élő architektúrális specifikációja. A kiinduló **Checkpoint v1 (Release Candidate 1)** matematikai és adatmodell-invariánsaira építve tükrözi a rendszer jelenlegi, élesben verifikált állapotát (**v0.1.16**, `kanban/done/001`–`189`, valamint az automatizált futási naplók alapján). *(Megjegyzés a `044` angol nyelvű kód- és dokumentációs szabványhoz: a kódbázis, UI, CLI, tesztek és felhasználói útmutatók 100%-ban angol nyelvűek; ez a kanonikus rendszerterv a szerző eredeti tervezési nyelvén, magyarul vezetett elsődleges architektúrális referencia.)*

Célja, hogy teljes, önmagában megálló specifikációt és architektúrális védőhálót biztosítson mind emberi fejlesztők, mind AI kódoló ágensek számára, garantálva a determinisztikus működést és a regressziómentes továbbfejlesztést.

---

## 1. Vízió, Termékelvek és Kognitív Architektúra

A rendszer célja a döntési helyzetekben jelentkező **kognitív és érzelmi tehermentesítés** biztosítása heterogén feladatok mellett. A felület egy őszinte tükör, amely mindig a valós helyzetet mutatja, és lehetővé teszi a felhasználó számára a gyors beavatkozást és önigazítást.

### Termékprioritások (`USER_WANTS.md`)
- **Platform sorrend:** `1. TUI` → `2. Obsidian Desktop` → `3. Obsidian Mobile` *(+ Standalone Browser Playground vizuális demóhoz és gyors kipróbáláshoz)*.
- **Közös alapelv (TUI, Desktop, Mobile):** **Minimalizmus** — zéró vizuális zaj, szegély nélküli tipográfia, kizárólag a fókuszban lévő elemhez tartozó vezérlők.
- **TUI és Desktop alapelv:** **Keyboard-first** — teljes, egér nélküli Vim-alapú munkafolyamat, kontextuális gyorsbevitel, teljes billentyűzet-paritás a fázisok és fiókok között.
- **Mobile alapelv:** **Teljesítmény és natív érintés-ergonómia** — szinkron optimista UI (`< 1 ms`), minimális flash-I/O, valódi mobil viewport/navbar/IME illeszkedés.

### A 3 Fázisú Munkafolyamat + Fiókok és Al-agendák

```text
[ Fázis 1: Brain Dump ] ──( Tab / Alt+2 / 'done' )──► [ Fázis 2: Triage (Swipe) ] ──► [ Fázis 3: Agenda ]
   - Ultra-minimalista, középre igazított prompt         - Balra: Később (Later)          - "Stream & Stones" (Patak és Kövek)
   - Nincs alatta felgyülemlő lista                      - Jobbra: Most (Now)             - Jelen idő primátusa
   - 1 sor = 1 azonnali lapos .md fájl                   - Konfigurálható swipe irányok   - Determinisztikus BFS rollup
   - Vim Insert / Normal mód (Esc megőrzi a draftot)     - +, -, x, r, o, O/>, i, s       - Ghost materializálás & Undo/Redo
                                                         - Accept All / Quick-Add (a)     - Beágyazott Sub-Agendák (O / >)
                                                                                          - Egy-fájlos betöltés (f/F) & Export (E)
                                                                                          - Later fiók (L) mappamozgatás nélkül
```

#### Kulcs UX-szabályok a fázisok között
- **Ultra-minimalista Brain Dump (`004`, `007`):** A beviteli mező függőlegesen és vízszintesen középen marad bő margóval; a rögzített gondolatok nem halmozódnak fel alatta listában. Az `Esc` billentyű Normal módba lép az írott draft elvesztése nélkül (`i`/`I`/`A` visszatér szerkesztésbe), míg a `Tab`/`Shift+Tab` és `Alt+1/2/3` bárhonnan — akár gépelés közben is — fázist vált.
- **Kontextuális Quick-Add (`a`) (`005`, `046`):** Az új gondolat mindig az aktuális pozícióba szúródik be: Triage-ben közvetlenül a következő kártyaként, Agendában / Later fiókban a kijelölt elem alá, Al-agendában pedig közvetlenül az aktuális szülőfeladat új gyermekeként (automatikus wikilinkkel).
- **Fókusz-stabilitás (`001`, `006`, `031`, `040`):** A háttér óra-tickek és külső szinkronizálások nem építhetik újra destruktívan az aktív beviteli mezőket; az inline szerkesztők és a Brain Dump kurzora percváltáskor is stabil marad.

---

## 2. Determinisztikus Adatmodell és Fájlszabályok

A rendszer atomjai a tiszta Markdown (`.md`) fájlok egy **egyetlen lapos mappában**. Nincs adatbázis és nincs fizikailag elkülönített mappa-mozgatás (`thoughts/now` és `thoughts/later` almappák szigorúan tilosak).

### 2.1 Fájlnév és Azonosító Konvenció
- Formátum: `YYYY-MM-DD-HHmm-abcd-[sanitized-text].md`
  - `YYYY-MM-DD-HHmm`: Pontos helyi létrehozási dátum és időpont (`getDateParts` / `TimeFormatOptions` seam-en keresztül).
  - `abcd`: 4 karakteres véletlenszerű alfanumerikus kód (azonos percen belüli ütközések ellen).
  - `[sanitized-text]`: A nyers szöveg NFD-normalizált, ékezetmentes, legfeljebb 60 karakteres ASCII slug változata (üres esetben `untitled`; támogatja az Obsidian fuzzy search funkcióját).
- **Ütközésvédelem (`032`, `041`):**
  - Létrehozáskor az `allocateUniqueId()` duplikált ID esetén determinisztikus `-2`, `-3`, ... utótagot ad.
  - Betöltéskor a `reconcileEngineState()` és a tároló adapterek kanonikus deduplikációval védik a rendszert azonos ID-jú fájlok ütközése ellen.

### 2.2 Workspace Sorrend Metaadat (`stream-and-stones.md`) (`062`)
A lapos `.md` fájlok sorrendjét és az aktív fázist a munkamappában tárolt könnyűsúlyú, Obsidian Sync / Syncthing barát plain-Markdown `stream-and-stones.md` (`WORKSPACE_META_FILENAME`, `WorkspaceMeta`, `version: 1`) őrzi (a korábbi `.stream-and-stones.json` fájlból automatikus egyszeri migrációval):
- Mezők: `version: 1`, `phase` (`'dump' | 'triage' | 'agenda'`), `triageQueue`, `nowOrder`, `laterOrder` (Markdown `## Triage`, `## Now`, `## Later` szekciókban `- [[id|title]]` sorokkal).
- A `reconcileEngineState()` minden külső betöltésnél kiszűri a már nem létező azonosítókat, a `laterOrder` és `triageQueue` listákból eltávolítja a `status: done` feladatokat (`011`), míg a `nowOrder` listában megtartja a `done` feladatokat (`060`), hogy azok az Agenda nézetben 0 perces időtartammal és kész stílussal láthatóak maradjanak a kifejezett takarításig (`clearDoneFromAgenda` / `X` billentyű / `clear-completed-from-agenda` parancs, `061`). Garantálja továbbá, hogy minden ID legfeljebb egy vödörben szerepeljen, és az indexeletlen külső/egyéb `.md` fájlokat **nem** tölti be automatikusan a `triageQueue`-ba (`062`: explicit felhasználói kontroll, fuzzy re-add és egy-fájlos betöltés útján vehetők fel).
- Redundáns és mobilon túlzott metaadat-írás elkerülése (`029`, `062`): ha egy művelet csak feladat-tartalmat módosít (pl. `+`/`-` időtartam, átnevezés) és a fázis/vödrök nem változnak, `stream-and-stones.md` írás nem történik; gyors sorrendi változásoknál debounced (`metaDebounceMs`) összevonás védi a mobil flash-I/O-t.

### 2.3 Szigorú YAML Frontmatter Séma és Round-Trip Robusztusság
```yaml
---
id: "2026-11-19-1723-a1b2-task-slug"
title: "The exact raw text as entered"
status: todo                      # Szigorúan: 'todo' | 'done'
anchored: false                   # Logikai kapcsoló: true (Stone) | false (Liquid)
due: "2026-11-19T18:00:00"        # Helyi ISO időbélyeg (kötelező, ha anchored: true)
duration: 30                      # Alapértelmezett: 30 perc (konfigurálható: defaultDurationMinutes)
links: []                         # A törzsből kinyert wikilinkek deduplikált listája
---

# The exact raw text as entered
```

#### Megvalósított Markdown / YAML védőhálók (`009`, `016`, `023`, `026`, `032`, `035`, `038`, `041`)
- **Extra frontmatter megőrzése (`extraFrontmatter`):** Minden nem-core Obsidian Properties mező (`tags`, `aliases`, `project`, beágyazott objektumok, 0-indent YAML listák) veszteségmentesen megmarad mentéskor.
- **H1 szinkronizálás átnevezéskor:** `updateTaskTitle()` a frontmatter `title` mezővel együtt a Markdown törzs egyező `# ...` H1 címsorát is frissíti.
- **Obsidian Properties tolerancia:** UTF-8 BOM levágása; `\r`, `\t`, `\"`, `\\` szabványos escape-elése; trailing szóközök tolerálása a `---` határolókon; `null` / `~` / üres értékek és kis/nagybetű-független `True`/`False`/`Null`/`status` kezelése; üres YAML listaelemek ignorálása; `[[target#heading|alias]]` wikilinkek kibontása a YAML `links` tömbből; szögletes zárójeles skalár címek (`[TAG] ...`) helyes feldolgozása; rugalmas és szigorú `parseDueInput()` validáció (támogatja a katonai/3-4 számjegyes `1700`/`930`, európai pont/vessző `17.00`/`17,00`, `h`/`H` jelöléseket és 12 órás `am`/`pm` formátumokat, miközben szigorúan elutasítja a nem valós naptári/idő értékeket és a csupasz számokat, `041`, `108`).

### 2.4 Időtartam (Duration) és Gráfbejárási (Rollup) Szabályok
- **Alapértelmezett és minimum mentett időtartam:** Konfigurálható (`defaultDurationMinutes`, alapértelmezett `30` perc, megengedett tartomány `1–1440` perc, `048`). Minden feladat fájlban tárolt `duration` mezője **`>= 0` perc** (`parseTaskMarkdown` elutasítja a `< 0` értékeket, `normalizeDuration` pedig `< 0` esetén `DEFAULT_DURATION_MINUTES`-re áll vissza, `119`); a `0m` feladatok (mind az aktív `todo` feladatok/kövek, mind az elvégzett `status: done` elemek) láthatóak maradnak az Agenda idővonalon (`060`, `119`).
- **Léptetési skála (UX):** Diszkrét ugrások (`DURATION_STEPS_MINUTES`): `0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50` perc, majd `60, 90, 120, 180, 240, 300` perc (`1, 1.5, 2, 3, 4, 5` óra), efelett pedig `60` perces (`1` órás) lépésekben folytatódik egészen a `1440` perces (`24` órás) felső korlátig (`118`, `119`).
- **Emberbarát időtartam-megjelenítés (`formatDuration`, `formatDurationBadge`, `109`, `160`):** A 60 perc alatti vagy azzal egyenlő időtartamok percként jelennek meg (`Nm`, pl. `1m`, `30m`, `60m`), míg a 60 perc felettiek óra-perc bontásban (`Xh Ym`, pl. `1h 30m`, illetve egész óránál `Xh`, pl. `2h`, `4h`, `5h`) a Core idővonal/badge kimeneteken, Obsidian nézetekben, TUI-ban és böngészős demóban; a `0m` al-agenda gyűjtőfeladatok (`133`) aktív alfeladatokkal zajmentes `30m (1 link)` / `45m (2 links)` rollup jelvényt kapnak (`0m + N` nélkül, `160`).
- **Rollup Sum (`calculateRollupSummary`, `calculateRollupDuration`, `getReachableTodoDescendants`):**
  - Dinamikusan, egymenetes queue-alapú BFS bejárással számított érték (`038`, `041`), **soha nem mentjük fájlba**.
  - Látogatottsági (`visited`) halmazzal véd a ciklikus hivatkozások (`A → B → A`) és a többszörös beszámítás ellen; nyitott Al-agenda vagy helybeni kibontott előnézet (`getSubAgendaTimeline`, `projectUnfoldedAgenda`, `buildSubAgendaPreview`) számításakor az opcionális `excludeIds` előre megjelöli a befoglaló szülőfeladatot, így ciklikus gráfokon sem számlálódik duplán a befoglaló szülő saját ideje (`185`).
  - Kizárólag a `status: todo` állapotú, elérhető gyermekek ideje adódik hozzá a gyökér saját idejéhez (a `done` gyermekek azonnal kiesnek a rollupból).
  - A `resolveLinkedTask()` támogatja mind a közvetlen ID-kat, az útvonalas és `.md` végződésű wikilinkeket (`folder/task-id.md`), mind a törzsben lévő checkboxos és cím-alapú hivatkozásokat (`- [ ] [[Task Title]]`), determinisztikus rangsorolással (`exact case todo > exact case done > case-insensitive todo > case-insensitive done`) (`069`, `070`).
  - A kiszámított `linkedTodoCount` mezőt a `TaskSlot` közvetlenül hordozza (nincs másodlagos gráfbejárás rendereléskor).

### 2.5 Egy-Fájlos Bemenet, Egységes Markdown Emésztés (Digestion) és Önálló Agenda Export (`src/core/list-file.ts`) (`045`, `048`, `052`, `061`, `063`, `076`–`080`)
- **Egységes Markdown Emésztés Határpontokon (Unified Boundary Digestion, `077`–`079`):**
  - Teljesítmény-okokból (mobil flash-I/O és hátteres óra-tickek védelme) a rendszer **nem** végez folyamatos törzs-emésztést minden háttér-fájlszkenneléskor (`loadTasks()`), hanem pontosan a két szándékolt felhasználói határponton futtatja a `digestMarkdownForTasks()` / `digestSubAgenda()` motort:
    1. **Markdown fájl betöltésekor az Agenda (vagy Triage) nézetbe** (`loadFromLinkFile` / `loadInputFile`, az Agenda `Load .md file…` gombjával, `f`/`F` interaktív fuzzy választóval vagy parancssori `--input` kapcsolóval), valamint
    2. **Feladat megnyitásakor Al-agenda (Sub-Agenda) nézetre** (`openSubAgenda` / `digestSubAgenda`, `O` / `>` / `↳`).
  - **Törzs (Body) és Fejléc (Head `links: [...]`) egységes értelmezése és szinkronizálása (`077`, `078`, `079`):**
    - A törzsben lévő sima Markdown teendő-sorok (`- [ ] Feladat címe` / `- [x] Kész feladat` wikilink nélkül) automatikusan feloldódnak meglévő feladatra (ID vagy cím szerint), vagy új lapos `.md` feladatként materializálódnak (`[x]` esetén `status: done`, `[ ]` esetén `status: todo`), a forrásfájl sora pedig helyben `- [ ] [[task-id|Feladat címe]]` formára frissül.
    - A még nem létező vagy félig előkészített (frontmatter nélküli) `.md` fájlokra mutató checkboxos (`- [ ] [[Cél]]`) és al-agenda listás (`- [[Cél]]`) wikilinkek adoptálják és teljes YAML frontmatterrel látják el a meglévő félig kész `.md` fájlt, vagy létrehozzák az új feladatfájlt (`079`).
    - A kódblokkokban (fenced code blocks ` ``` `) lévő hivatkozásokat a motor figyelmen kívül hagyja, megvédve a dokumentációs és példakódokat a véletlen feladatképzéstől (`079`).
    - A törzsből kinyert linkek (dokumentum-sorrendben) és a YAML frontmatter fejlécben (`links: [...]`) szereplő linkek veszteségmentesen egyesülnek (`deduplicate([...bodyLinks, ...frontmatterLinks])`), majd a frissített `links: [...]` lista visszaíródik a fájl YAML frontmatter **fejlécébe** (frontmatter nélküli listafájloknál `type: stream-and-stones-list` fejléccel).
    - A szülő feladat törzsében lévő `- [ ] [[Title]]` checkboxok automatikusan kétirányúan szinkronizálódnak az alfeladatok állapotváltozásával (`- [x] [[Title]]` ha az alfeladat kész, `- [ ]` ha újranyitják) (`073`).
- **TUI Interaktív Fuzzy Markdown Fájlválasztó (`f` / `F`, `079`):**
  - A TUI Agenda (`f`, `agenda.loadFile`) és Triage (`F`, `triage.loadFile`) nézetekben teljes funkcionalitású interaktív modális fájlválasztó áll rendelkezésre billentyűzet-navigációval (`↓`/`j`, `↑`/`k`), `Tab` kiegészítéssel, lekérdezés-szűréssel és rangsorolással (az `agenda-*.md` exportok prioritást élveznek legfrissebb dátum szerint).
- **Egy-rétegű bemenet és Nem-Destruktív Üres Betöltés Védelem (`045`, `076`, `078`):**
  - Szigorúan **nem rekurzív** (egyrétegű), megőrzi a fájl sorrendjét. A tiszta `extractSingleLayerLinkedTaskIds()` alapértelmezetten (`includeDone: false`) kihagyja a `done` feladatokat, míg az exportált `type: stream-and-stones-agenda` fájlok Agenda nézetbe való visszatöltésekor (`loadFromLinkFile(..., 'agenda')`) alapértelmezetten tartalmazza a `done` feladatokat is (`includeDone: true`, `076`), hogy a korábbi napi agendák elvégzett elemei is láthatóak maradjanak `0m` időtartammal (`060`, `063`).
  - Ha egy fájlból 0 feladat oldható fel (`taskIds.length === 0`) vagy a fájl üres, a nem-destruktív védőkorlát (`applied: false`) **érintetlenül hagyja az aktuális Agenda/Triage állapotot**, megelőzve az üres törlést (`078`), és diagnosztikai figyelmeztetést ad a feloldatlan linkek (`Tasks folder` tippel) és az átugrott `done` feladatok számáról (`formatLinkFileLoadStatus`, `076`).
  - CLI szinten a `--input` kapcsolóval betöltött fájl tartósan perzisztálódik a `stream-and-stones.md` munkaterület-állapotba (`078`).
- **Önálló Agenda Export (`exportAgendaMarkdown`):**
  - Az aktuális Agenda vagy Al-agenda kiexportálható önálló Markdown fájlba `type: stream-and-stones-agenda` (`AGENDA_EXPORT_FRONTMATTER_TYPE`) és `links: [...]` frontmatterrel, valamint `- [ ] [[task-id|Title]]` / `- [x] [[task-id|Title]]` listaelemekkel (`includeDone: true` alapértelmezéssel a teljes napi pillanatképhez, `063`).
  - Alapértelmezett export fájlnév (`buildAgendaExportFilename`): gyökérnél `agenda-YYYY-MM-DD.md`, al-agendánál `agenda-<slug>-YYYY-MM-DD.md`; az automatikus határ-pillanatképek (`buildAgendaSnapshotFilename` / `buildAgendaTimestampedSnapshotFilename`) minden felületen másodperc-pontos `agenda-YYYY-MM-DD-HH-mm-ss.md` névvel készülnek (`128`, `131`, `137`).
  - Az export felületek (`StreamAndStonesPluginController`, TUI `E`, CLI `--export-agenda`) az `isReservedWorkspaceFilename()` őrrel megakadályozzák a belső munkaterület- és előzményfájlok (`stream-and-stones.md`, `.stream-and-stones.json`, `agenda-history.md`) véletlen felülírását (`154`, `160`).
  - A tároló adapterek (`FsTaskRepository`, `ObsidianVaultRepository`) mind a `stream-and-stones-agenda`, mind a `stream-and-stones-list` fájlokat figyelmeztetés nélkül átugorják és stat-cache-elik (`task: null`), közös Obsidian Vault használatakor pedig a `FsTaskRepository.readMarkdownFile`, valamint a TUI `Load .md` (`f`/`F`) és mappa-kvalifikált `Export` (`E`, pl. `Exports/agenda-YYYY-MM-DD.md` → `<vault>/Exports/`) is feloldja a Vault-relatív útvonalakat és wikilinkeket `..` útvonal-bejárás védelemmel (`160`, `161`).

---

## 3. A "Stream & Stones" (Patak és Kövek) Agenda Motor Szabályrendszere

1. **Egységes Kártyaméret, Kezdési Idő Kijelzés és Címtördelés (`071`, `072`, `073`):**
   - A feladatok grafikus megjelenítése a nézetben egységnyi méretű (nem naptár-szerűen nyújtott dobozok). Az időtartamot és a határokat numerikusan a rollup idő határozza meg.
   - Az Agenda idővonal a kognitív terhelés minimalizálása érdekében **kizárólag a kezdési időpontot (`HH:MM`) jelzi ki** (`071`), felesleges és redundáns befejezési időintervallumok nélkül.
   - A kiválasztott feladat címe keskeny terminálon vagy mobil nézetben automatikusan több sorba tördelődik (`072`), így a teljes cím levágás nélkül olvasható marad mind az Agendában, mind a Később (Later) fiókban és a TUI Triage kártyáján (`073`).
2. **A Jelen Idő Primátusa:** A valós jelen idő (`now()`) folyamatosan folyik és minden elemet maga előtt tol. Ha egy Kő (`[STONE]`) `due` ideje a múltba kerül, a jelen idő azonnal eltolja azt is `now()`-ra.
3. **Szigorú Sorrendtartás és Kövek Után Folyó Feladatok (`111`, `112`):**
   - A folyékony (Liquid) feladatok sorrendje sérthetetlen; nincs Tetris-típusú előreugrás.
   - **Kövek után folyó feladatok (`111`):** A felhasználó agendájában (`tasks` / `nowOrder`) vagy al-agendájában egy aktív Kő mögött szereplő folyékony feladatok kezdési időpontjának alsó korlátját a megelőző kövek befejezése határozza meg (`minStartMs`), megelőzve, hogy egy Kő utánra tervezett feladat időben visszafelé szivárogjon a Kő előtti résekbe.
   - **Kő-határon átnyúló átrendezés (`111`, `112`):** A folyékony feladatok a Köveken át is szabadon mozgathatók fel/le (`J`/`K`, valamint az Obsidian és Browser Demo felületén az `↑`/`↓` kártyagombokkal `112`), közvetlenül vezérelve, hogy a Kő előtt vagy után folynak. A Ghost materializálás (`materializeGhost`, `materializeGhostInSubAgenda`) a Kő előtti résekbe szúrja be a létrehozott feladatot (`beforeStoneTaskId`).
4. **Teljes Átugrás és Ghost Elemek:**
   - Ha egy folyékony feladat rollup ideje nem fér be a kurzor és a következő Kő közötti résbe, a feladat nem vágódik ketté, hanem **teljes egészében átugorja a Követ**.
   - A keletkező időrésben megjelenik egy **Ghost feladat (`[GHOST]`)**: egy átmeneti, fájl nélküli elem, amely mutatja az üres sávot.
   - **Sub-minute Ghost védelem (`016`):** Ghost kizárólag akkor jön létre, ha `Math.round(gapMs / 60_000) > 0` (soha nem jelenik meg értelmetlen `0m` Ghost).
   - **Élő Ghost materializálás (`027`, `029`, `030`, `031`):** A Ghost egy kattintással / `m` gombbal materializálható valós `.md` feladattá. Ha a felhasználó lassan gépel, a mentés pillanatában az aktuális élő résidő (minimum `1` perc) kerül a létrehozott feladatba; ha a rés időközben eltűnt, a Ghost nyomtalanul felszívódik.
5. **Kő-Kő Ütközések:** A folyékony feladatok a köveket nem tolhatják el, de a kövek a mögöttük álló köveket eltolják, ha rálógnának egymásra (azonos `due` esetén bemeneti sorrendtartással).
6. **Kövesítés (`[STONE]` rögzítés) a Feladat Aktuális Helyzetéhez (`002`):**
   - Amikor egy folyékony feladatot kővé alakítunk (`anchored: true`, `anchorAtCurrentPosition`), a Kő `due` időbélyege **nem az aktuális jelen időhöz (`now()`), hanem a feladat idővonalon elfoglalt aktuális pozíciójának kezdőidőpontjához (`slot.start`, teljes helyi ISO dátum + idő formátumban: `YYYY-MM-DDTHH:mm:00`)** rögzül.
   - A feladat így pontosan ott szilárdul meg a patakban, ahol éppen áll (éjféli dátumváltáson átnyúló feladatoknál is, visszaugrás nélkül).
   - A Kő időpontjának kézi eltolása külön újraidőzítési (`S` / reschedule) művelet, amely `HH:MM` megadásakor szintén a feladat aktuális idővonal-pozíciójának (`slot.start`) naptári napját veszi alapul.
   - A kő feloldása (`s` egy már rögzített Kövön — Agendában, Triage-ben és Later fiókban is) eltávolítja a `due` időbélyeget és visszaállítja a feladatot folyékony állapotba (`anchored: false`).
7. **Beágyazott Egyrétegű Al-agendák (Sub-Agendas) (`046`, `048`, `051`):**
   - Bármely feladat megnyitható szerkesztés (`o`) mellett **Al-agendaként** is (`O` / `>` / `↳` gomb / konfigurálható egér- vagy érintés-művelet) Agendából, Triage-ből vagy Later fiókból.
   - Egy Al-agenda szigorúan a szülőfeladat közvetlen, egyrétegű `links` listájából (`getDirectLinkedTaskIds`) áll össze, miközben a rollup számításhoz a teljes workspace feladat-térképét használja.
   - Tetszőleges mélységig egymásba ágyazható (`Agenda › Parent › Child` morzsaút-sávval, ciklikus `A → B → A` visszalépésnél automatikus morzsaút-visszacsévéléssel); kilépéskor (`<` / `Backspace` / `Esc`) a szülő nézetben pontosan az adott feladaton áll vissza a kurzor. A hivatkozási gráf általános irányított gráf (`185`): kizárólag a közvetlen önhivatkozás (`A → A`) tilos, míg a többelemű hurkok (`A → B → A`) a Markdown fájlokkal teljes paritásban minden UI műveletben (Quick-Add, Re-Add, Group, Arrange drag-and-drop, Elevate) megengedettek árva-hurok elleni pozíciómegőrzéssel.
   - Teljes al-agenda műveletkészlet: gyors gyermekfeladat-hozzáadás (`addSubtaskToParent`), átrendezés a szülő linkjein belül (`reorderSubtaskInParent`), al-agenda pozícióhoz kövesítés (`anchorAtSubAgendaPosition`), Ghost materializálás (`materializeGhostInSubAgenda`), önálló export (`exportSubAgendaMarkdown`). A gyökér `nowOrder`-re vonatkozó `deferNowToLater` művelet al-agendában biztonságosan védett.
8. **Undo / Redo és Külső Újratöltés Invariánsok (`010`, `011`, `023`, `026`, `029`):**
   - Korlátos history stack (`DEFAULT_MAX_HISTORY_SIZE = 100`), no-op állapotváltozások nem hoznak létre felesleges Undo bejegyzést.
   - Külső fájl/Vault szerkesztésnél a `syncExternalState()` megőrzi és rebázisolja az Undo/Redo történetet (beleértve a külsőleg újranyitott `done` → `todo` feladatokat is).
   - A `PersistentEngine` monoton `mutationGeneration` számlálóval védi a párhuzamos `reload()` hívásokat a friss felhasználói műveletek felülírásától.

---

## 4. Architektúra: Decoupled Core (Hexagonális Architektúra)

A rendszer szigorúan leválasztott rétegekből épül fel, **zéró UI-keretrendszer függőséggel** a Core, a TUI és az Obsidian rétegekben egyaránt:

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        CORE ENGINE (src/core/ — Pure TS)                   │
│  - Types & Duration Scale (types.ts)                                       │
│  - Timeline Calculator (timeline.ts: calculateTimeline, formatTimeline)    │
│  - Single-Pass BFS Graph Walker (graph.ts: calculateRollupSummary)         │
│  - Strict YAML/Markdown Parser & Serializer (parser.ts)                    │
│  - Single-Layer Link Input & Agenda Export (list-file.ts)                  │
│  - State Machine + Sub-Agendas + Bounded Undo/Redo (state.ts)              │
│  - Persistence Ports & Reconciliation (ports.ts)                           │
│  - Shared Headless UI Interaction Helpers (interactions.ts)                │
│  - Unified Settings & Control Schema (settings.ts)                         │
│  - i18n & Timezone Seams (i18n.ts, time.ts)                                │
└──────────────────────────────────────┬─────────────────────────────────────┘
                                       │ TaskRepository Port
                                       ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   PERSISTENCE ENGINE (src/adapters/)                       │
│  - PersistentEngine (mutationGeneration guard, Promise.all I/O, onMutated) │
│  - FsTaskRepository (atomic write, stat cache, fs.watch self-echo guard)   │
└──────────────┬───────────────────────┴───────────────────────┬─────────────┘
               ▼                                               ▼
┌──────────────────────────────┐               ┌─────────────────────────────┐
│   VIM TUI & CLI (src/tui/)   │               │  OBSIDIAN PLUGIN & DEMO     │
│ - Zero-dep ANSI Renderer     │               │  (src/obsidian/, src/demo/) │
│ - Vim Bindings + Custom Keys │               │ - VaultRepository (stat/O1) │
│ - O(1) Timeline Memoization  │               │ - VaultSync (serialized)    │
│ - 40-col & 7-row Safe Layout │               │ - ViewModel (optimistic UI) │
│ - Scrollable Help & Inspector│               │ - Phase-Scoped DOM Views    │
│ - JSON Config & CLI Flags    │               │ - Desktop Keyboard & Mouse  │
└──────────────────────────────┘               │ - Mobile Touch & Benchmark  │
                                               │ - Browser Playground Demo   │
                                               └─────────────────────────────┘
```

### Rétegszabályok és Teljesítmény-Garanciák
- **A Mag Szabálya (`tests/core/purity.test.ts` által kikényszerítve):** A `src/core/` nem tartalmazhat `import from 'obsidian'`, `node:*` / `fs` / `path` importot, sem globális böngésző/Node objektumokat (`window`, `document`, `process`).
- **Angol nyelvű kódbázis + többnyelvű i18n katalógusok és IANA időzóna (`044`, `067`, `070`, `127`, `137`):** A kódbázis és fejlesztői felületek alapnyelve az angol (`[TASK]`, `[STONE]`, `[GHOST]`). A `src/core/i18n.ts` (`SUPPORTED_LOCALES = ['en', 'hu', 'de']`, `DEFAULT_LOCALE = 'en'`, `EN_MESSAGES`, `HU_MESSAGES`, `DE_MESSAGES`, `createTranslator`) és a `src/core/time.ts` (`DEFAULT_TIME_ZONE = 'local'`, `getDateParts`, `isValidTimeZone`, `parseTimestampInTimeZone`, `TimeFormatOptions`) végponttól végpontig biztosítja a többnyelvű üzenetkezelést és az IANA időzóna-számítást (`Intl.DateTimeFormat`) a Core, TUI és Obsidian rétegekben (`CoreStateMachine.locale`, `PersistentEngine.locale`, `ObsidianPluginController`, `TuiController`).
- **Adapter & Sync teljesítmény (`022`, `028`, `029`, `032`, `035`, `052`, `055`, `062`, `074`, `075`):**
  - Stat-gated `O(changed)` fájlolvasás és exportált Agenda cache (`task: null`) a felesleges mobil flash-I/O elkerülésére.
  - Self-write és self-delete echo-szűrés mind `FsTaskRepository` (`fs.watch`), mind `ObsidianVaultRepository` (`VaultSyncController`) oldalon; sorosított `VaultSync` újratöltések.
  - `PersistentEngine`: párhuzamos (`Promise.all`) task `.md` és `stream-and-stones.md` írás (debounced `metaDebounceMs` opcióval) + szinkron `onMutated` callback, így az `ObsidianViewModel` `< 1 ms` alatt frissíti a DOM-ot még `4×` lassított CPU és `10 ms` Android Capacitor flash-késleltetés mellett is.
  - Függőben lévő debounced metaírások (`stream-and-stones.md`) biztonságos ürítése (`flushPendingMetaWrites`) TUI kilépéskor, munkamappák váltásakor és vegyes feladatmódosításoknál (`074`, `075`).
- **Keményítés és adatbiztonság (`082`–`091`):** Triage Replace-vs-Append banner megszüntetése és gomb-dupla-tap védelem (`082`); CommonMark kódkerítés-biztos emésztés és sub-agenda szerkesztés (`087`); Undo-val visszaállítható adoptált jegyzetek, `[WIP]` wikilinkek, vault-gyökér export védelem, DST/naptár validáció és `O(N)` rollup index (`088`); TUI Quick-Add reload crash, keskeny Stone prompt, Unicode/CJK/surrogate biztonság, F1/Alt billentyűkötések (`089`); Obsidian gyorsútvonalak, érintési gesztusok, CSS specificitás, sorosított plugin életciklus és Demo paritás (`086`, `090`); robusztus CDP kártya-swipe E2E (`091`).
- **Teljesítménykeretek, kódkarbantartás és demó-paritás (`094`–`115`):** Durva interaktív teljesítménykeretek (`tests/adapters/perf-budget-io.test.ts`, `094`); tiszta Markdown test-szinkronizálási segédfüggvények leválasztása a `core/body-sync.ts` modulba (`095`, `096`, `098`); közvetlen egységtesztek a `workspace-meta-file.ts` (`099`), `ports.ts` (`100`), `types.ts` (`101`), `persistent-engine.ts` (`102`), TUI (`103`, `106`), Obsidian (`104`), Demo (`105`), `settings.ts` (`107`), `graph.ts` (`113`), `parser.ts` (`114`) és `timeline.ts` (`115`) modulokhoz; rugalmas `parseDueInput` formátumok (`108`), emberbarát időtartam-megjelenítés (`109`), kövek után folyó feladatok és kő-határ átrendezés (`111`, `112`), valamint Obsidian Sync izolációs tesztőr (`110`).
- **Funkcionális bővítések, mobil üzemidő, cross-platform TUI és kutatások (`116`–`137`):**
  - **Adatvédelem és megbízhatóság:** Kizárás-alapú Sync-őr (soha nem szünetelteti a Sync-et, takarítja a bent ragadt `_sns-*` kizárásokat, `116`); `0m` feladatok és `24h`-ig léptethető óránkénti időtartamok (`118`, `119`); Brain Dump automatikus sortördelés (`120`), jól olvasható és kattintható `.md` státuszüzenetek (`121`), nem-üres Agenda betöltésénél Replace/Append párbeszédablak (`122`), valamint futtatható kód/dokumentáció/kanban konzisztencia-tesztek és lezárt ellentmondások archiválása (`C001`–`C005`, `123`, `124`).
  - **Obsidian mobil akkumulátor-kímélés (`125`):** Nulla háttér-időzítő bezárt/háttérbe tett nézetnél, és percre igazított `setTimeout` ébresztések látható nézetnél (`computeNextTickDelayMs`).
  - **Vault-szintű csak-olvasható Quick-Add (`126`):** `quickAddScope` (`'tasks-folder' | 'folders' | 'vault'`), `## External` mutációmentes mutatók a `stream-and-stones.md`-ben (`isExternalTask`), és nagy Vault méretnél is `< 3 ms` `fastSearchVaultIndex`.
  - **Napirend-előzmények, Hide Done, Arrange & Grouping (`128`–`133`, `185`):** `agenda-history.md` naplózás (`recordAgendaHistory`) és `Hide Done` nézetkapcsoló (`H`, `129`); külön Scroll vs. Drag-and-Drop `Arrange Mode` (`M`, bal oldali `≡` fogantyú, jobb oldali görgetési sáv, szél-autoscroll, `130`); másodperc-pontos `agenda-YYYY-MM-DD-HH-mm-ss.md` automatikus pillanatképek (`128`, `131`, `137`); TUI `f`/`F` görgethető fuzzy kereső, rekurzív fájllista és `Ctrl+t` mappafa (`132`); kijelölés (`v`), csoportosítás meglévő vagy új `0m` Al-agendába (`p` / kártyára dobás), szintemelés (`U`/`T`/morzsaútra dobás), valamint szétbontás (`U`) közvetlen önhivatkozás-védelemmel és többelemű hurkok (`A → B → A`) támogatásával (`133`, `185`).
  - **Cross-platform TUI (`134`) és felfedezések (`135`, `136`):** Linux/macOS/Windows raw-mode billentyűk, külső szerkesztő indítás, OS-natív konfigurációs útvonalak és `fs.watch` normalizálás (`src/tui/platform.ts`); Toggl ökoszisztéma-elemzés (`135`, felhőszinkron elutasítva `085` miatt) és helybeni Al-agenda kibontás (`I003` / `136`, türelmesen parkoltatva a `133` mindennapi használata alatt).
- **Kódmély keményítés, 100%-os `src/` seedelt fuzz-lefedettség és élő TUI/Obsidian/Mobile verifikáció (`138`–`164`):**
  - **Állapot-, időzóna-, Arrange-, export- és előzmény-keményítés (`138`–`141`, `161`–`164`):** `completedAt` újranyitáskori törlése és időzóna/külső-reload Undo rebázisolása; perchatár-szintű `completedAt` ütemezés a `calculateTimeline()` idősíkon (`162`, nincs `:59`→`:00` ping-pong) és TUI `selectedSlotKey` kijelölés-identitás megőrzése percfordulókor/újratöltéskor (`162`); TUI és Obsidian Arrange módban (`M`) kijelölt feladatokra (`v`), ghost résre vagy csak-olvasható külső jegyzet célpontra eső `Enter`/`→`/fogd-és-vidd védőkorlát, sikertelen csoportosításkor a kijelölés helyben tartása, testreszabott `task.group` címke a TUI Arrange sávban, valamint egyedi `Alt+1/2/3` gyorsbillentyű-tiszteletadás a TUI promptokban (`163`, `164`); `agenda-history.md` izoláció, szinkron-cache, végponttól végpontig injektált `nowFn` óra-propagáció (`PersistentEngine`, `ObsidianPluginController`, `ObsidianViewModel`, `TuiController`, `Demo`) és teljes Al-agenda kurációs naplózás (`→ sub-agenda`, `from sub-agenda`, `sub-agenda pos X → Y`, több-szülős DAG hivatkozások és gyökér `nowOrder`-ben is szereplő feladatok Al-agenda kapcsolásai, `161`, `163`); közös `getTaskLinkTarget`/`linkChildIntoParentNode` kattintható Vault-relatív külső-jegyzet wikilinkek (`[[ útvonal | cím ]]`) minden Al-agenda kapcsoláshoz, sima jelölőnégyzet-felismeréshez és `exportAgendaMarkdown` exporthoz, `syncReferencingBodyWikilinks` külső útvonal-megőrzés átnevezéskor, `#`-elválasztó biztonsági visszaesés, valamint `resolveLinkedTask` `externalPath`-feloldás veszteségmentes újraimportálással (`163`, `164`); Al-agenda ős-ciklusvédők, atomi külső-jegyzet útválasztás és `done` elhalasztási védelem; `hideDone` export/üres-állapot paritás; munkamenetenként cache-elt Quick-Add vault-index; élő `locale` cache-invalidálás; szóközös mappaneveket és csupasz `<id>.md` `tasksFolder` útvonalakat is pontosan feloldó kattintható státusz-linkek (`161`).
  - **100%-os `src/` determinisztikus fuzz-kampány (`143`–`155`):** Seedelt (Mulberry32) invariáns- és differenciális fuzz-tesztek a teljes `src/` kódbázisra (`core` állapotsorozat + Markdown round-trip + emésztés + bemenet-parserek + export + timeline + gráf/body-sync + history/ports + fuzzy/interactions/i18n/time/types, `adapters` `PersistentEngine`/`FsTaskRepository`, `tui` render/kulcsok/beállítások/app/CLI, `obsidian` headless + UI/gesztus/Fast-Path/plugin-shell, és `demo`). Több tucat valós élő hiba javítva: útvonal-átlépés és fenntartott-ID felülírás, `Object.prototype`-kulcs összeomlások, wikilink/heading/paste injekció, `EISDIR` olvasási fallback, cache-aliasing és reload/unload/scenario versenyhelyzetek, DOM/timer/rAF szivárgások, Fast-Path chrome/inline-szerkesztő árvák, valamint `NaN`/CJK/keskeny-pane határvédelmek.
  - **Al-agenda fizika, integritás, általános hurok-paritás, mappák közötti export-betöltés, mobil érintés/billentyűzet paritás és feature-drift szerződések (`181`–`189`):** Pontos `resolveGhostInsertIndex` Ghost materializálás átugrott folyékony feladatok és soron kívüli Kövek mellett is; egységes `unlinkTasksFromParentBody` sima jelölőnégyzet és több-linkes sorok tiszta leválasztásához; teljes `Object.prototype`-kulcs (`toString`, `constructor`, `valueOf`, `hasOwnProperty`) védelem a `CoreStateMachine`, `body-sync` és TUI vezérlő/megjelenítő rétegekben (`hasOwnTask`/`getOwnTask`/`setOwnTask`); szigorított TZ/DST spring-forward előreléptetés és ISO-validálás; `isSafeManagedTaskId` félig előkészített azonosító-védőkorlát; `PersistentEngine` hibatűrő debounced meta flush és `reload()` mutáció-generációs őr; poszt-szerializált `saveTask` gyorsítótár; egységes `./` és `.` mappanormalizálás (`normalizeVaultFolder`) a `core`, `adapters` és `obsidian` rétegekben; megosztott `scoreTaskSearchMatch` és `scoreMarkdownFileSearchMatch` keresési pontozók (`fuzzySearchTasks`, `findGroupParentCandidates`, `fuzzySearchMarkdownFiles`, `fuzzySearchDirectoryEntries`, Demo `Load .md`), amelyek strukturált generált és külső `ext-` azonosítóknál és `.md` fájlneveknél csak a slugra, mappára és `>= 5` karakteres literális részsztringre illesztenek a véletlen utótag- és dátumszámjegy-tévesztések kizárására; az eredeti `Checkpoint v1 §2.4` / `US-08` általános irányított gráf-modell teljes helyreállítása minden UI rétegben (`185`: kizárólag az `A → A` önhivatkozás kizárása, `excludeIds` ciklikus Al-agenda/Inspector burkoló-megmaradás, árva-hurok elleni ütemezés-megőrzés `groupTasksIntoParent`-ben és hurokbiztos `elevateTasksFromSubAgenda`); exportált `agenda-*.md` (`stream-and-stones-agenda`) fájlok nem-destruktív, mappák közötti és megtisztított külső-jegyzet (`ext-*`) hidratálása (`186`: `hydrateExternalFilesAsReadOnly` + `preserveSourceMarkdown`, fájlok duplikálása vagy pillanatképek módosítása nélkül); látható 1-érintéses `Export .md` gomb és `···` Local Menu export-akció Agenda és Al-agenda nézetekben (`187`); teljes 49-elemű `EDITABLE_OBSIDIAN_SHORTCUTS` billentyűparancs-beállító felület, `step-selected-duration-up`/`down` parancsok (`23` Obsidian parancs), `−`/`+` érintéses időtartam-gombok Triage/Agenda/Later nézetekben és Local Menükben, valamint már kijelölt kártya érintésekor is helyreálló `.sns-root` billentyűfókusz mobil Bluetooth billentyűzetekhez (`188`); továbbá iparági szabványú Feature-Drift megelőző szerződés-mátrix (`docs/FEATURE-CONTRACTS.md`) és futtatható keresztplatform paritásteszt-csomag (`tests/feature-drift-contracts.test.ts`, `189`).
  - **Élő Obsidian Desktop & Mobile E2E regressziójavítások és `122`–`133` lefedettség (`156`, `157`):** `.sns-root .sns-footer button.sns-status-link` specificitás-védelem az Obsidian globális `button:not(.clickable-icon)` szabályával szemben, pixel-stabil Brain Dump lábléc-pozicionálás sortördelt státuszüzeneteknél (IME `@media (max-height: 480px)` statikus visszaállással), tömörített mobil Help overlay (28 sor, `360×800`-on görgetés nélkül a `.mobile-navbar` felett, `156`); továbbá mobil/touch kijelölt kártya `flex-direction: row; flex-wrap: wrap` sorbaigazítása (`flex: 1 1 1px` fősor + `flex: 1 0 100%` műveletsor, hogy az `≡` húzófogantyú `>= 48×38px` és az `○`/`●` jelölő a kijelölt kártyán se essen szét függőleges sorokra), `.sns-triage-prompt-actions` sortörés és `.is-destructive` hiba-színű jelölés `360px`-en, `@container sns-root (max-width: 400px)` fejléc-tömörítés magyar/német (`hu`/`de`) 0-túlcsordulásos megjelenítéshez (akár egyidejű Triage/Later/Redo jelvényekkel is), valamint mindkét élő E2E futtató bővítése a `122`–`133` funkciókészletre (`157`).
  - **Élő TUI (PTY) regressziójavítások, `quickAddScope` paritás és automatizált `verify:tui` E2E csomag (`158`, `159`):** `TUI_ESCAPE_CODE_TIMEOUT_MS = 50` ms (`readline.emitKeypressEvents` a Node `500 ms` alapértelmezése helyett, így a gyors Vim `Esc` → billentyű szekvenciák sosem olvadnak össze `Alt+<key>`-jé), félreérthetetlen `0m` Al-agenda rollup felirat (`(30m · 1 link)` / `(1h 15m · 15m + 2 links)`), oszlopigazított lokalizált `hu`/`de` TUI címkék (`[FELADAT]`/`[KŐ]`/`[KÉSZ]`/`[SZELLEM] Szellemrés`, `[AUFGABE]`/`[STEIN]`/`[ERLEDIGT]`/`[GEIST] Geisterlücke`), tartós `[ARRANGE]` felső sor + `≡`/`·` kártyajelölés és `N done hidden · H: show` jelző, rögzített Kő / kész elem biztonságos átugrása Arrange módban (`j`/`k`), vágásmentes `80×24` lábléc-tippek minden alapmódban (`158`), teljes TUI `quickAddScope`/`quickAddFolders`/`quickAddExcludeFolders` paritás (`detectObsidianVaultRoot`, `FsTaskRepository.listExternalQuickAddPaths`, egységes `resolveAppendPickerView`, `--init-settings` mezőmegőrzés és közös Obsidian Vault külső fájl-útvonal feloldás `o` megnyitáskor, `159`), valamint 9-pontos élő PTY E2E futtató (`scripts/verify-tui-live.mjs`, `npm run verify:tui`).
- **Minimalizmus-őr (`085`):** regressziós teszt garantálja, hogy a kódbázis kizárólag lokális fájlokat használ, telemetria / Kibana / Elasticsearch / külső megfigyelő szolgáltatás nélkül.
- **Obsidian Desktop & Mobile UI architektúra (`013`, `019`, `025`, `034`, `050`, `052`, `055`, `058`, `059`, `065`, `068`):**
  - Fázisokra bontott nézetmodulok (`views/{phase-dump,phase-triage,phase-agenda,overlays,keyboard,dom-utils}.ts`).
  - Kétlépcsős `O(1)` derived `(state, minuteMs, timeZone)` + snapshot memoizálás, in-place DOM óra/Ghost frissítések, `O(N)` lineáris Agenda kártya render (`nowOrderSet`), inaktív nézeteknél tick kihagyás, rögzített fejléc és lábléc görgethető `.sns-body` mellett.
  - **Obsidian Mobile (`body.is-mobile.is-phone`) specifikus garanciák:**
    - Floating `.mobile-navbar` alatti kitakarás kizárása (`max(var(--view-bottom-spacing, 0px), var(--navbar-height, 52px) + ...)` mind `.sns-root`, mind `.sns-help-backdrop` esetén).
    - Egysoros kompakt fejléc (`34–38px`), minimális 5-gombos touch műveletsáv `360px` telefonokon (`>= 44×38px`, `gap: 6px`, natív Obsidian Local Menu `···` Agenda és Later elemeken is), touch quick-add gombok Triage-ben (`+ Add`) és Agendában (`+ Quick-add task`) plusz Local Menu `Add task below…` / `Add linked subtask…` (`068`), konfigurálható Agenda és külön állítható Later kártya swipe/long-press gesztusok (`agendaSwipe*`, `laterSwipeLeftAction` alap: `'promote'`, `laterSwipeRightAction` alap: `'remove'`, `laterLongPressAction` alap: `'menu'`, szemantikus keretszínekkel `178`), teljes szélességű inline átnevezés (`~234px`) és Ghost kitöltés (`~244px`), egysoros sub-agenda breadcrumb (`~39px`), valamint egyoszlopos, görgetés nélküli Help overlay (`360×800 @ 3×` / `1080×2400` képernyőn a teljes 28 kompakt sor látható a `.mobile-navbar` felett, `058`, `156`).
    - Virtuális billentyűzet (`max-height: 480px`) nézettömörítés (`390×440` IME viewport).
    - `data-ignore-swipe="true"` a Triage kártyákon és Help overlay-en (nem nyitja meg az Obsidian Mobile oldalsávját), `pointer-events: none` a nem-szerkesztett kártyacímeken + `ev.target === card` szűrés `lostpointercapture`-re (nem szakítja meg a húzást), rAF-összevont swipe fizika, élvédő (`touchEdgeGuardPx`), multi-touch és dupla-swipe védelem, `twoTapTitleOpen` biztonságos két-koppintásos jegyzetmegnyitás.

---

## 5. Egységes Beállítások és Testreszabható Vezérlés (`src/core/settings.ts`)

A TUI (`src/tui/settings.ts`, `--config`, `--init-settings`, `--show-settings`) és az Obsidian Plugin (`StreamAndStonesSettingTab`) közös, tiszta sémára (`CoreSettings`, `sanitizeCoreSettings`) épül (`047`, `048`, `049`, `051`):

- **Munkaterület és Alapok:** `homeFolder` (Obsidian `tasksFolder` alias kompatibilitással), `exportFolder`, `quickAddScope` (`'tasks-folder' | 'folders' | 'vault'`), `quickAddFolders`, `quickAddExcludeFolders`, `locale` (`'en'` | `'hu'` | `'de'`), `timeZone` (`'local'` vagy tetszőleges érvényes IANA zóna, pl. `'America/New_York'`), `tickIntervalMs` (`1000–300000`, alap: `5000`), `defaultDurationMinutes` (`1–1440`, alap: `30`), `recordAgendaHistory` (`false` alapértelmezéssel, `agenda-history.md`).
- **Billentyűzet (`KeybindingMap` — 50 `ControlActionId`):** Minden navigációs, fázisváltó, Triage, Agenda, Later, Sub-Agenda, csoportosítás/szintemelés (`agenda.toggleSelect`: `v`, `task.group`: `p`, `task.elevate`: `U`, `task.elevateToRoot`: `T`), elrendezési mód (`agenda.toggleArrangeMode`: `M`), elvégzettek elrejtése (`agenda.toggleHideDone`: `H`), export/betöltés (`agenda.loadFile`: `f`, `triage.loadFile`: `F`), kész feladatok takarítása (`agenda.clearDone`: `X`) és Undo/Redo művelet szabadon átköthető; a módosított billentyűk dinamikusan megjelennek a gombokon, lábléc-tippekben és Help overlay-ekben (`formatActionKeyLabel`).
- **Desktop Egér (`MouseControlSettings`):** `titleClickAction` (`open-edit` | `open-sub-agenda` | `select-only`), `titleDoubleClickAction` (`open-edit` | `open-sub-agenda` | `rename` | `none`), `middleClickAction` (`open-sub-agenda` | `open-edit` | `done` | `none`), `timeClickAction` (`set-stone-time` | `toggle-stone` | `none`), `enableHoverActions`.
- **Mobil Gesztusok (`MobileGestureSettings`):** `swipeThresholdPx` (`24–300`, alap: `72`), `swipeRightAction` / `swipeLeftAction` (`now` | `later` | `done` | `none`), `touchEdgeGuardPx` (`0–100`, alap: `24`), `dragStartSlopPx` (`2–32`, alap: `6`), `twoTapTitleOpen` (`true`), `tapTitleAction` (`open-edit` | `open-sub-agenda`), `agendaSwipeRightAction` (`done` | `remove` | `defer` | `toggle-stone` | `open-sub-agenda` | `group` | `elevate` | `quick-add` | `menu` | `none`, alap: `'done'`), `agendaSwipeLeftAction` (alap: `'remove'`), `agendaLongPressAction` (`menu` | `done` | `toggle-stone` | `rename` | `open-sub-agenda` | `group` | `elevate` | `quick-add` | `none`, alap: `'menu'`), valamint külön állítható Later fiók gesztusok (`178`): `laterSwipeLeftAction` (`promote` | `remove` | `done` | `open-sub-agenda` | `menu` | `quick-add` | `none`, alap: `'promote'`), `laterSwipeRightAction` (alap: `'remove'`), `laterLongPressAction` (`menu` | `promote` | `remove` | `done` | `rename` | `open-sub-agenda` | `quick-add` | `none`, alap: `'menu'`).

---

## 6. Verifikált Core Algoritmus, Tesztelési Piramis és Kiadás (BRAT)

### 6.1 Core Referencia Algoritmus és Alap Tesztkimenet
```typescript
export function calculateTimeline(
  tasks: readonly TaskNode[],
  currentTime: Date,
  taskLookup?: TaskCollection,
): TimelineSlot[] {
  // 1. Aktív (todo) kövek és folyékony feladatok szétválasztása (egymenetes BFS rollup-pal)
  // 2. Kövek időrendi rendezése, eltolása now() alapján és kő-kő ütközések feloldása
  // 3. Folyékony feladatok szigorú sorrendű elhelyezése teljes kő-átugrással és >=1m Ghost képzéssel
  // 4. Maradék kövek és megelőző rések lezárása
}
```

#### Referencia Futási Kimenet (`formatTimeline`, angol standardizálás után)
```text
--- 1. TEST: Baseline (3x 30m liquid tasks) ---
17:23 - 17:53 [TASK] Task A (30m)
17:53 - 18:23 [TASK] Task B (30m)
18:23 - 18:53 [TASK] Task C (30m)

--- 2. TEST: Stone in stream + Full jump + Ghost gap ---
17:23 - 17:53 [TASK] Task A (30m)
17:53 - 18:00 [GHOST] Ghost (7m)
18:00 - 18:30 [TASK] [STONE] Meeting (30m)
18:30 - 19:00 [TASK] Task B (30m)

--- 3. TEST: Present-time primacy (Past Stone pushed to now()) ---
17:23 - 17:43 [TASK] [STONE] Past Stone (20m)
17:43 - 17:58 [TASK] Liquid Task (15m)
```

### 6.2 Többszintű Verifikációs Piramis és Spike-First TDD (`054`–`058`)
- **Spike-First TDD alapelv (`058`):** UI-, layout- vagy mobil-teszt rögzítése előtt mindig kötelező egy gyors, empirikus spike (élő DOM geometria, CSS custom property értékek, `getEventListeners()`, screenshot vizsgálat), hogy téves feltételezések ne okozzanak vakvágányokat.
- **Automatizált kapuk:**
  1. `npm run typecheck && npm test` — szigorú TypeScript ellenőrzés + 59 Vitest tesztfájl (879 teszt; 100%-os `src/` seedelt fuzz-lefedettség `083`, `143`–`155`, `172`, `173`, `177`, durva teljesítménykeret `084` + interaktív/IO út `094` + `O(V+E)` `projectUnfoldedAgenda` / megosztott `TaskLinkIndex` `buildSubAgendaPreview` és TUI/Obsidian gyorsutak `172`/`174`/`176` + `O(V+E)` multi-source `collectReachableTaskIds` Group-választó & `O(1)` Arrange drag ciklusvédő, `O(V+E)` `collectCycleCreatingChildIds` Al-agenda Quick-Add/Re-Add ciklusős-kizárás, inkrementális `createIncrementalTaskLinkIndex` emésztés, indexelt body-sync/Sub-Agenda átrendezés és egymenetes TUI választó-renderelés `177`/`179`/`184`, Later fiók swipe/long-press gesztusok, szemantikus keretszínek, Later Local Menu és 3-platformos nem-destruktív `removeFromLater` (`D`/`×`/swipe) + külső-jegyzet `openSubAgenda` védelem `178`/`179`, Ghost/unlinking/TZ-DST/perzisztencia-keményítés, `./`/`.` mappa-, TUI prototípuskulcs-paritás, strukturált ID / fájlnév keresési, általános hurok-paritás és feature-drift szerződéses regresszióőrök `181`–`189`, local-only/zéró-telemetria őr `085`, repo-konzisztencia őr `124`, rugalmas időpont-értelmezés `108`, emberbarát időtartam-megjelenítés `109`/`160`, kövek után folyó feladatok és kő-határ átrendezés `111`, `completedAt` rögzítés `123`/`162`, vault-szintű csak-olvasható keresés és közös Vault Markdown feloldás/betöltés/export `126`/`159`–`164`, előzménynapló és Al-agenda audit/óra-paritás `129`/`161`/`163`/`164`, Arrange mód `130`/`163`/`164`, csoportosítás/szintemelés `133`, cross-platform TUI `134`/`162`–`164`, élő CSS/Help/Arrange/Prompt/Locale, TUI PTY, export-védőkorlát és státusz-link regresszióőrök `156`–`164`, determinisztikus zoom-kompenzált élő Desktop E2E nézetablak `166`/`177`, `I003` tiszta `projectUnfoldedAgenda`/`buildSubAgendaPreview` projekció és keményített csak-olvasható TUI + Obsidian Desktop/Mobile/Demo Task Inspector előnézet + `toggle-task-inspector` parancs `169`–`174`, `176`, valamint teljes modul-szintű egységtesztek `core`, `adapters`, `tui`, `obsidian`, `demo` rétegekben).
  2. `npm run verify` — 10/10 User Story (`US-01`–`US-10`) végponttól végpontig valós lapos `.md` fájlokon.
  3. `npm run verify:tui` — 9/9 élő interaktív TUI PTY E2E ellenőrzés a lefordított `dist/tui/cli.js` binárison (`80×24` és `40×14`): gyors `Esc` Vim szekvenciák (`50 ms` timeout), Brain Dump/Triage/Stone/Ghost + lemez-szinkron Undo/Redo, `completedAt` rögzítés + tartós `Hide Done` jelző + `agenda-history.md`, Arrange mód (`≡`/`·`, kő-átugrás) + Mark/Group `0m` rollup/Sub-Agenda/Elevate, `f`/`^t` mappafa + Replace snapshot, vágásmentes `80×24` láblécek, `fs.watch` külső szinkron + tiszta terminál-leállás, élő `hu`/`de` lokalizáció (`158`), valamint közös Vault `quickAddScope` csak-olvasható külső jegyzet Quick-Add + Undo (`159`).
  4. `npm run verify:obsidian` — 11/11 élő Obsidian Desktop E2E ellenőrzés Obsidian CLI-vel (DOM, fókusz, túlcsorduló scroll pin, külső `property:set` szinkron, 069 sub-agenda, 070 IANA timeZone, `122`–`133` Arrange/Grouping/Elevate/Hide Done/History/Replace snapshot/External Quick-Add/`hu`/`de` lokalizáció, `173`–`174` csak-olvasható Task Inspector `i` & `Sub-Agenda preview:` + in-place `j`/`k` frissítés, 0 `dev:errors`).
  5. `npm run verify:mobile` — 12/12 élő Obsidian Mobile (`obsidian dev:mobile on` + CDP) ellenőrzés: `390×844`, `360×640`, `360×800 @ 3×` (`1080×2400`) és `390×440` (IME) viewportok, valódi compositor touch swipe és Arrange drag-and-drop (`Input.dispatchTouchEvent` átrendezés + kártyára dobás csoportosításhoz), élvédő, Help overlay, minimal 5-gombos action strip és `068` touch quick-add, Replace/Append sortörés és destruktív stílus, Hide Done, `360px` `hu`/`de` egysoros fejléc, `360×800` és `390×440` IME Task Inspector & `Sub-Agenda preview:` geometria (`.mobile-navbar` feletti illeszkedés és in-place váltás, `173`–`174`), `4×` CPU throttling + `15 ms` szimulált Capacitor flash-I/O késleltetés, in-app benchmark, 0 `dev:errors` (részletek: `docs/MOBILE-TESTING-EVALUATION.md`).
  6. **On-Device Mobil Benchmark (`src/obsidian/mobile-benchmark.ts`, `057`):** Valódi telefonon futtatható `stream-and-stones:run-mobile-benchmark` parancs (és Settings gomb), amely izolált `_sns_mobile_bench_*` mappában méri a tényleges Android/iOS flash-I/O és UI késleltetést + DOM geometriát, takarít, és kiírja a `StreamAndStones-Mobile-Report.md` riportot a Vaultba.

### 6.3 Folyamatos Kiadás Mobilra (Obsidian BRAT) (`053`)
- `npm run release:brat` (`scripts/release-brat.mjs`) és `.github/workflows/release.yml`: szinkronban tartja a `package.json`, a gyökér `manifest.json`, az `obsidian/manifest.json` és a `versions.json` fájlokat, validálja a 3 BRAT csatolmányt (`main.js`, `manifest.json`, `styles.css`, `isDesktopOnly: false`), és publikálja a GitHub Release-t (aktuális kiadások: `0.1.1`, `0.1.2`, `0.1.3`, `0.1.4`, `0.1.5`, `0.1.6`, `0.1.7`, `0.1.8`, `0.1.9`, `0.1.10`, `0.1.11`, `0.1.12`, `0.1.13`, `0.1.14`, `0.1.15`, `0.1.16` — a `0.1.8`–`0.1.16` egyelőre csak helyi tag, a push/publikálás a tulajdonosra vár).

---

## 7. Kész (`status: done`) Feladatok és Agenda Kuráció (`060`, `061`, `063`, `064`)

- **Láthatóság, Időbélyeg-Rögzítés és Vizuális Megkülönböztetés (`060`, `123`, `129`):**
  - Amikor egy feladatot az Agenda (vagy Al-agenda) nézetben készre (`status: done`) állítunk (`x` / `Space` / `✓`), az elem a helyén marad (`nowOrder`-ben, illetve a szülő `links` listájában), rögzíti a `completedAt` befejezési időbélyeget (`123`) úgy, hogy a későbbi futó idő és a Kövek ne tolják el a múltbeli kész tételeket (`mergePinnedDoneSlots`), és nem tűnik el azonnal. A `H` (`agenda.toggleHideDone`) nézetkapcsolóval a kész feladatok nem-destruktívan elrejthetők vagy visszahozhatók (`129`). (A `triageQueue` és `laterOrder` listákból a `done` feladatok továbbra is azonnal kikerülnek.)
  - Megjelenése minden platformon egységesen elkülönül az aktív `todo` feladatoktól:
    - **TUI (`src/tui/render.ts`):** `[DONE] ` címke, `(0m)` időtartam-jelvény, valamint kombinált **ANSI dim (`\x1b[2m`), szürke (`\x1b[90m`), dőlt (`\x1b[3m`) és áthúzott (`\x1b[9m`)** formázás. A Task Inspector (`i`) egyszerre mutatja a 0 perces Agenda-összecsukást és a fájlban megőrzött/rollup időtartamot (`Done (0m in Agenda; saved 30m)`).
    - **Obsidian Desktop & Mobile (`src/obsidian/views/phase-agenda.ts`, `obsidian/styles.css`):** `.is-done` (`data-status="done"`), `✓` `.sns-badge-done` jelvény, `0m` időtartam, valamint **halványított (`opacity: 0.58`) + áthúzott (`text-decoration: line-through`) + dőlt (`font-style: italic`)** stílus a címen, időintervallumon és időtartam-jelvényen.
  - **1-gombos újranyitás (Toggle Done/Todo):** Egy már `done` feladaton az `x` / `Space` billentyű vagy a `✓` gomb megnyomása visszaállítja `status: todo` állapotba, azonnal visszaadva a teljes mentett/rollup időtartamát az idővonalon.
- **Nulla Effektív Időtartam és Befejezett Kő (`[DONE] [STONE]`) Szabály (`060`, `061`):**
  - A `calculateTimeline()` számításában minden `status: done` feladat effektív időtartama **0 percre zsugorodik** (`start === end`), miközben a `TaskNode` és a `.md` fájl `duration` mezője, valamint a `calculateRollupSummary()` érintetlen marad.
  - Ha egy rögzített Kő (`anchored: true`) kerül `status: done` állapotba, többé **nem képez blokkoló akadályt a jövőben**: a folyékony feladatok nem ugranak át felette, és nem keletkezik Ghost rés egy már elvégzett Kő előtt (`061`).
- **Skálázható Takarítás (`clearDoneFromAgenda` / `X`), Agenda Kuráció és Fuzzy Quick-Add (`061`, `063`, `064`):**
  - Az Agenda nézetben az `X` billentyűvel (`agenda.clearDone`) vagy az Obsidian `Clear completed (done) tasks from Agenda` paranccsal egyetlen művelettel (teljes Undo/Redo támogatással) eltávolíthatók a befejezett `done` elemek a `nowOrder` listából (vagy al-agendában a szülő hivatkozásaiból), így a `stream-and-stones.md` hosszú távon sem nő korlátlanul, miközben a `.md` fájlok megmaradnak.
  - Bármely feladat eltávolítható az Agendából (`removeFromAgenda`, `.md` törlés nélkül, Undo támogatással); Triage befejezésekor vagy `.md` betöltésekor meglévő Agenda esetén Replace (automatikus másodperc-pontos `agenda-YYYY-MM-DD-HH-mm-ss.md` pillanatképpel, `131`) vagy Append választható (`063`, `122`).
  - A `quick-add` (`a` / `+ Add` / `+ Quick-add task`) valós idejű fuzzy kereséssel lehetővé teszi meglévő és opcionálisan Vault-szintű csak-olvasható feladatok gyors felvételét is (`064`, `126`), opcionális `agenda-history.md` naplózással (`129`).
  - Az `exportAgendaMarkdown()` alapértelmezetten (`includeDone: true`, `063`) mind az aktív `todo`, mind a `done` feladatokat exportálja a teljes napi pillanatképhez (explicit `includeDone: false` opcióval csak-`todo` export is kérhető), míg az `extractSingleLayerLinkedTaskIds()` alapértelmezetten kihagyja a `done` feladatokat (`includeDone: false`, kivéve `type: stream-and-stones-agenda` fájlok Agenda visszatöltését).

---

## 8. Fejlesztői / Ágens Direktíva (Task Hand-off & Védőkorlátok)

Ha új fejlesztést vagy hibajavítást adsz ki emberi fejlesztőnek vagy kódoló ágensnek, a következő szabályok kötelezőek:

> **Fejlesztői direktíva:**
> 1. **Hexagonális tisztaság:** A `src/core/` réteg kizárólag tiszta TypeScript lehet, zéró külső függőséggel (sem Obsidian API, sem Node `fs`/globális objektumok nem megengedettek; `tests/core/purity.test.ts` mindig zöld).
> 2. **Adatmodell-invariánsok:** Lapos `.md` tárolás (`now/` és `later/` almappák tilosak), `extraFrontmatter` megőrzése, dinamikus (nem perzisztált) BFS rollup, angol nyelvű kód/UI az `i18n` és `timeZone` seam-ek megtartásával.
> 3. **Termékprioritás és minimalizmus:** Tartsd tiszteletben a `USER_WANTS.md` sorrendjét (TUI → Desktop → Mobile; minimalizmus mindenhol, keyboard-first TUI+Desktopon, optimista teljesítmény Mobilon).
> 4. **Spike-First TDD és Kanban fegyelem:** UI/mobil tesztek előtt végezz gyors empirikus spike-ot; a munkát vezesd a `kanban/` mappában (`todo/` → `in-progress/` → `done/` + `kanban/board.md`).
> 5. **Verifikáció:** A feladat akkor kész, ha a releváns egység- és integrációs tesztek (`npm run typecheck && npm test`), a termék- és élő TUI-ellenőrzés (`npm run verify && npm run verify:tui`), valamint UI/Obsidian módosításnál a `npm run verify:obsidian` és `npm run verify:mobile` 100%-ban zöldek.
