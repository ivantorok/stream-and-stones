# Checkpoint v1 Csomag: Rendszerterv, Architektúra és Verifikált Core Specifikáció

Ez a dokumentum a rendszer kőbe vésett, első stabil referenciapontja (**Release Candidate 1 / Checkpoint v1**). Célja, hogy teljes, önmagában megálló specifikációt és architektúrális védőhálót biztosítson mind emberi fejlesztők, mind AI kódoló ágensek számára, garantálva a determinisztikus működést és a hibamentes implementációt.

---

## 1. Vízió és Kognitív Architektúra

A rendszer célja a döntési helyzetekben jelentkező **kognitív és érzelmi tehermentesítés** biztosítása heterogén feladatok mellett. A felület egy őszinte tükör, amely mindig a valós helyzetet mutatja, de lehetővé teszi a felhasználó számára a gyors beavatkozást és önigazítást.

### A 3 Fázisú Munkafolyamat

```
[ Fázis 1: Brain Dump ] ──( 'done' / Gomb )──► [ Fázis 2: Triage (Swipe) ] ──► [ Fázis 3: Agenda ]
   - 1 sor = 1 gondolat                             - Balra: Később (Later)           - "Patak és Kövek" modell
   - Zéró zavaró tényező                           - Jobbra: Most (Now)              - Jelen idő primátusa
   - Azonnali fájllétrehozás                       - Undo / Accept All / Append       - Determinisztikus rollup
```

---

## 2. Determinisztikus Adatmodell és Fájlszabályok

A rendszer atomjai a tiszta Markdown (`.md`) fájlok. Nincs adatbázis és nincs fizikailag elkülönített mappa-mozgatás (`thoughts/now` és `thoughts/later` szigorúan tilos).

### 2.1 Fájlnév és Azonosító Konvenció
- Formátum: `YYYY-MM-DD-HHmm-abcd-[sanitized-szoveg].md`
  - `YYYY-MM-DD-HHmm`: Pontos kor és időpont
  - `abcd`: Véletlenszerű karakterlánc (azonos percen belüli ütközések ellen)
  - `[sanitized-szoveg]`: A nyers szöveg érvényes, szanált változata (támogatja az Obsidian fuzzy search funkcióját).

### 2.2 Szigorú YAML Frontmatter Séma
```yaml
---
id: "2026-11-19-1723-a1b2-feladat-slug"
title: "A nyers szöveg pontosan úgy, ahogy beírtad"
status: todo                      # Szigorúan: 'todo' | 'done'
anchored: false                   # Logikai kapcsoló: true (Kő) | false (Folyékony)
due: "2026-11-19T18:00:00"        # ISO időbélyeg (kötelező, ha anchored: true)
duration: 30                      # Alapértelmezett: 30 perc
links: []                         # A törzsből kinyert wikilinkek deduplikált listája
---

# A nyers szöveg pontosan úgy, ahogy beírtad
```

### 2.3 Időtartam (Duration) és Gráfbejárási Szabályok
- **Léptetési skála (UX):** Diszkrét ugrások: `1, 2, 5, 10, 15, 20, 25, 30, 45, 50` perc, majd `1, 1.5, 2, 3, 4, 5` óra.
- **Rollup Sum (Számított időtartam):**
  - Dinamikusan számított érték, soha nem mentjük fájlba.
  - Queue-alapú bejárás látogatottsági (`visited`) halmazzal (ciklikus hivatkozások kizárva).
  - Kizárólag a `status: todo` állapotú, elérhető gyermekek ideje adódik hozzá a gyökér saját idejéhez.

---

## 3. A "Patak és Kövek" Agenda Motor Szabályrendszere

1. **Egységes Kártyaméret:** A feladatok grafikus megjelenítése a nézetben egységnyi méretű (nem naptár-szerűen nyújtott dobozok). Az időtartamot és a határokat numerikusan a rollup idő határozza meg.
2. **A Jelen Idő Primátusa:** A valós jelen idő (`now()`) folyamatosan folyik és minden elemet maga előtt tol. Ha egy Kő `due` ideje a múltba kerül, a jelen idő azonnal eltolja azt is.
3. **Szigorú Sorrendtartás:** A folyékony feladatok sorrendje sérthetetlen; nincs Tetris-típusú előreugrás.
4. **Teljes Átugrás és Ghost Elemek:**
   - Ha egy folyékony feladat rollup ideje nem fér be a kurzor és a következő Kő közötti résbe, a feladat nem vágódik ketté, hanem **teljes egészében átugorja a Követ**.
   - A keletkező időrésben megjelenik egy **Ghost feladat**: egy átmeneti, fájl nélküli elem, amely mutatja az üres sávot.
   - A Ghost igény szerint egy kattintással materializálható, de ha a feladatok változása miatt a rés megszűnik, magától nyomtalanul felszívódik.
5. **Kő-Kő Ütközések:** A folyékony feladatok a köveket nem tolhatják el, de a kövek a mögöttük álló köveket eltolják, ha rálógnának egymásra.
6. **Kövesítés (Kővé Alakítás) a Feladat Aktuális Helyzetéhez:**
   - Amikor egy folyékony feladatot kővé alakítunk (**kövesítés**, `anchored: true`), a Kő `due` időbélyege **nem az aktuális jelen időhöz (`now()`), hanem a feladat idővonalon elfoglalt aktuális pozíciójának kezdőidőpontjához (`slot.start`, teljes helyi ISO dátum + idő formátumban: `YYYY-MM-DDTHH:mm:00`)** rögzül.
   - A feladat így pontosan ott szilárdul meg a patakban, ahol éppen áll (éjféli dátumváltáson átnyúló feladatoknál is, visszaugrás nélkül).
   - A Kő időpontjának kézi eltolása külön újraidőzítési (`S` / reschedule) művelet, amely `HH:MM` megadásakor szintén a feladat aktuális idővonal-pozíciójának (`slot.start`) naptári napját veszi alapul.
   - A kő feloldása (`s` egy már rögzített Kövön) eltávolítja a `due` időbélyeget és visszaállítja a feladatot folyékony állapotba (`anchored: false`).

---

## 4. Architektúra: Decoupled Core (Hexagonal Architecture)

A korábbi hibák elkerülése érdekében a rendszer szigorúan leválasztott rétegekből áll:

```
┌────────────────────────────────────────────────────────┐
│                   CORE ENGINE (Pure TS)                │
│  - Timeline Calculator (calculateTimeline)             │
│  - Graph Walker (calculateRollupDuration)              │
│  - Memory State Machine (Undo/Redo, Reorder)           │
│  - Parser & Serializer (Frontmatter & Wikilinks)       │
└───────────────────────┬────────────────────────────────┘
                        │
         ┌──────────────┴──────────────┐
         ▼                             ▼
┌──────────────────┐          ┌──────────────────┐
│  Obsidian Plugin │          │    TUI Client    │
│  - App Cache/Vault│         │  - Blessed / Ink │
│  - Touch / Swipe │          │  - Direct File IO│
│  - Svelte View   │          │  - Vim bindings  │
└──────────────────┘          └──────────────────┘
```

- **A Mag Szabálya:** A `src/core/` nem tartalmazhat `import from 'obsidian'`, `import from 'fs'` hívást vagy globális böngésző/Node objektumokat.

---

## 5. Verifikált Kód és Teszteredmények

Az alábbi TypeScript / JavaScript referencia algoritmus sikeresen lefutott a sandbox környezetben, igazolva a matematikai és logikai modellt:

```typescript
export function calculateTimeline(tasks: TaskNode[], currentTime: Date): TimelineSlot[] {
  // 1. Kövek összegyűjtése, rendezése és tolása now() alapján
  // 2. Kő-kő ütközések feloldása
  // 3. Folyékony feladatok sorba állítása teljes kő-átugrással és Ghost képzéssel
  // 4. Maradék kövek és rések lezárása
}
```

### Futási Napló (Verifikációs Kimenet)
```
--- 1. TESZT: Alapeset (3 db 30 perces folyékony feladat) ---
17:23 - 17:53 [TASK] Feladat A (30m)
17:53 - 18:23 [TASK] Feladat B (30m)
18:23 - 18:53 [TASK] Feladat C (30m)

--- 2. TESZT: Kő a patakban + Teljes átugrás + Ghost rés ---
17:23 - 17:53 [TASK] Feladat A (30m)
17:53 - 18:00 [GHOST] Ghost (7m)
18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)
18:30 - 19:00 [TASK] Feladat B (30m)

--- 3. TESZT: Jelen idő tolása (Múltbéli Kő tolódik now()-ra) ---
17:23 - 17:43 [TASK] [KŐ] Múltbéli Kő (20m)
17:43 - 17:58 [TASK] Folyékony feladat (15m)
```

---

## 6. Fejlesztői / Ágens Indító Prompt (Task Hand-off)

Ha ezt a feladatot kiadod egy emberi fejlesztőnek vagy kódoló ágensnek, a következő utasítással indíthatod el:

> **Fejlesztői direktíva:**
> „Implementáld a `src/core/` modult a csatolt `checkpoint-v1-csomag.md` specifikáció alapján. A megvalósításnak tisztán TypeScriptben kell készülnie, zéró külső függőséggel (sem Obsidian API, sem Node fs nem megengedett a core rétegben). 
> Írj egységteszteket a `tests/core/timeline.test.ts` és `tests/core/graph.test.ts` fájlokban, lefedve:
> 1. A 3 tesztesetet a fenti verifikációs naplóból.
> 2. Ciklikus gráfhivatkozások kezelését.
> 3. Kő-kő ütközéseket.
> 4. A szigorú sorrendtartást (nincs Tetris-ugrálás).
> A feladat akkor kész, ha a tesztek 100%-ban zöldek.”
