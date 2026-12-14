# Szenario-Format

Eine Mission (Station) als reine Daten. Kein Code, keine Closures. Ein Szenario ist ein Objekt vom Typ `Scenario` und übersteht `JSON.parse(JSON.stringify(x))` unverändert. Es kann in einer `.ts`-Datei, in einer `.json`-Datei oder in einem Editor entstehen.

Referenz-Beispiel: Station 1 in [`src/game/scenarios/storage-bay.ts`](../src/game/scenarios/storage-bay.ts).

| Datei | Aufgabe |
|---|---|
| `src/game/scenario/schema.ts` | Die Typen. Verbindlicher Vertrag. |
| `src/game/scenario/conditions.ts` | `evaluate`, `evaluateStatic`: prüft eine Bedingung. |
| `src/game/scenario/compile.ts` | `compileScenario(s)`: macht aus Daten eine `Station`. |
| `src/game/scenario/validate.ts` | `validateScenario(x)`: Liste der Fehler mit Pfad. |
| `src/game/scenarios/` | Die Szenarien selbst. |

## Aufbau

```ts
const scenario: Scenario = {
  format: 1,              // Versionsnummer des Formats
  id: 'storage-bay',      // eindeutig
  sector: 1,              // 1, 2 oder 3: Ort in der 3D-Welt
  name, tagline, intro, outro, radioIntro?, radioOutro?,
  system: { hostname, user, home, env?, disks?, processes?, fs },
  commands?: [ ... ],     // eigene Befehle, z. B. airlock
  steps: [ ... ],         // Ziele, mindestens eins
  feedback?: [ ... ],     // Reaktionen der Welt auf Fehlversuche
  evidence?: [ ... ],     // optionale Beweise
};
```

`compileScenario` prüft zuerst mit `validateScenario` und wirft bei Fehlern einen `Error` mit allen Meldungen. Die Flags (siehe unten) gehören zur kompilierten Station und werden bei jedem Aufruf von `shellOptions()` zurückgesetzt. Das entspricht den Modulvariablen der handgeschriebenen Stationen.

## Bedingungen

Eine Bedingung beschreibt ein Ergebnis, nie den getippten Befehl. Jedes Objekt hat genau einen Hauptschlüssel, dazu optionale Zusatzschlüssel.

| Bedingung | Bedeutung | Beispiel |
|---|---|---|
| `{ all: [...] }` | Alle Teilbedingungen gelten. | `{ all: [{ output: 'a' }, { output: 'b' }] }` |
| `{ any: [...] }` | Mindestens eine gilt. | `{ any: [{ flag: 'x' }, { stepDone: 's1-open' }] }` |
| `{ not: c }` | Die Bedingung gilt nicht. | `{ not: { dir: '/tmp/x' } }` |
| `{ printed, by? }` | Ein Befehl der Zeile hat den Text auf stdout geschrieben (auch in eine Pipe oder Datei). `by` schränkt auf Befehlsnamen ein. | `{ printed: 'NOTFALLPROTOKOLL' }` |
| `{ output, times? }` | Die Terminalausgabe der ganzen Zeile enthält den Text, mindestens `times`-mal (Standard 1). | `{ output: 'KEYFRAG_C=', times: 1 }` |
| `{ used: [...] }` | Einer dieser Befehle lief und war erfolgreich (Exit 0). | `{ used: ['mkdir'] }` |
| `{ ran, arg?, code? }` | Einer dieser Befehle lief (beliebiger Exit-Code, außer `code` ist gesetzt). `arg` ist ein regulärer Ausdruck auf ein Argument. | `{ ran: ['tail'], arg: '^-f' }` |
| `{ raw }` | Die rohe Zeile passt auf den regulären Ausdruck. Letzter Ausweg. | `{ raw: '^sudo ' }` |
| `{ fact }` | Benannte, tolerante Prüfung aus `checks.ts`: `showed-working-dir` oder `listed-files`. | `{ fact: 'listed-files' }` |
| `{ cwd, orBelow? }` | Arbeitsverzeichnis ist `cwd` oder, mit `orBelow`, darunter. | `{ cwd: '/srv/storage', orBelow: true }` |
| `{ file, contains?, executable? }` | Reguläre Datei. Optional mit Inhalt oder mit x-Bit für den Besitzer. | `{ file: '/opt/run.sh', executable: true }` |
| `{ dir }` | Verzeichnis existiert. | `{ dir: '/srv/airlock/config' }` |
| `{ missing }` | Weder Datei noch Verzeichnis. | `{ missing: '/var/crash/core' }` |
| `{ process, alive? }` | Ein Prozess dieses Namens läuft. Mit `alive: false`: er ist weg. | `{ process: 'heat_miner', alive: false }` |
| `{ killed, signal?, notSignal? }` | Die Zeile hat einen Prozess dieses Namens beendet, optional mit bestimmtem Signal. | `{ killed: 'rogue_daemon', signal: 9 }` |
| `{ flag }` | Ein Szenario-Befehl hat dieses Flag gesetzt. | `{ flag: 'airlock-open' }` |
| `{ stepDone }` | Der Schritt mit dieser Id ist gelöst. | `{ stepDone: 's1-open' }` |

Reguläre Ausdrücke stehen als String in den Daten und werden einmal kompiliert. Es gibt keine Flags wie `i`.

`all` und `any` verknüpfen Aussagen über die ganze Zeile. Sie binden nicht an einen einzelnen Befehl der Zeile.

Innerhalb von Szenario-Befehlen gilt `evaluateStatic`: Es gibt keine eingegebene Zeile. `printed`, `output`, `used`, `ran`, `raw`, `fact` und `killed` sind dort `false`. `not` darum davon `true`. Dateisystem, Prozesse, Flags und Schritte funktionieren normal.

## Dateisystem

`system.fs` beschreibt die Kinder von `/`. Ein Knoten ist:

- ein **String**: Datei mit diesem Inhalt, Besitzer ist der Szenario-Benutzer, Modus 644.
- `{ type: 'file', content, owner?, group?, mode? }`: Datei mit Rechten.
- `{ type: 'dir', children, owner?, group?, mode? }`: Verzeichnis.
- `{ type: 'log', seed, lines, host, templates, inject?, owner?, mode? }`: erzeugtes Log.

Ein Log-Knoten wird mit `makeLog` aus `loggen.ts` gebaut. Gleicher `seed` ergibt immer dieselbe Datei. In `templates` stehen Vorlagen mit `{n}` (Zahl), `{ip}` und `{user}`. `inject` setzt feste Zeilen an einen 0-basierten Index, etwa die eine Zeile, die der Spieler finden muss.

```ts
'update.log': {
  type: 'log', seed: 11, lines: 60, host: 'storage-bay',
  templates: ['updater[{n}]: verifying signature ... ok', 'airlockd[377]: heartbeat ok'],
  inject: { 20: 'updater[4411]: change RW-1042 requested by tkessler via fernwartung, target 9.4.1' },
},
```

Ohne `owner` und `mode` wird das Log zur einfachen Datei, wie ein String.

`system` kennt außerdem `env`, `disks` (Tabelle für `df`) und `processes` (`pid`, `user`, `command`, optional `cpu`, `mem`, `tty`, `stat`, `ignoresTerm`, `protected`).

## Szenario-Befehle

Ein Befehl, den es nur in diesem Szenario gibt, etwa ein Gerätetool. Er hat einen Namen, eine man-Seite, einen `usage`-Text und eine Liste von Regeln. Die Regeln werden von oben nach unten geprüft, die erste passende antwortet. Passt keine, kommt `usage` mit Exit-Code 2.

Eine Regel hat:

- `args`: Tests auf die Argumente (Index 0 ist das erste Argument nach dem Namen). `{ arg: 0, is: 'open' }` oder `is: ['a', 'b']`, `{ arg: 1, missing: true }` (fehlt oder leer), `{ arg: 1, digits: '7391' }` (die Ziffern des Arguments ergeben diese Zahl, "73-91" passt).
- `when`: eine Bedingung (statisch, siehe oben).
- `output`: Zeilen, mit `\n` verbunden. Eine Zeile ist ein String oder `{ if, then, else }`. Im Text steht `{{arg0}}`, `{{arg1}}` ... für das jeweilige Argument.
- `code`: Exit-Code, Standard 0.
- `set`: Flags, die gesetzt werden, wenn diese Regel antwortet.

Beispiel `airlock` (gekürzt):

```ts
commands: [{
  name: 'airlock',
  man: { name: 'airlock', summary: '...', synopsis: 'airlock status | airlock open CODE', description: '...', examples: ['airlock status'] },
  usage: 'usage: airlock status | airlock open <code>',
  rules: [
    { args: [{ arg: 0, missing: true }], output: STATUS },
    { args: [{ arg: 0, is: 'status' }], output: STATUS },
    { args: [{ arg: 0, is: 'open' }], when: { not: HAS_CONF },
      output: ['airlock: cannot read ...: No such file or directory', 'airlock: bridge power offline'], code: 2 },
    { args: [{ arg: 0, is: 'open' }, { arg: 1, missing: true }], output: ['airlock: missing access code', 'usage: airlock open <code>'], code: 2 },
    { args: [{ arg: 0, is: 'open' }, { arg: 1, digits: '7391' }],
      output: ['airlock-02: code accepted', 'airlock-02: hydraulics engaged', 'airlock-02: door OPEN'], set: ['airlock-open'] },
    { args: [{ arg: 0, is: 'open' }], output: ['airlock-02: ACCESS DENIED (wrong code)'], code: 1 },
    { output: ["airlock: unknown subcommand '{{arg0}}'", 'usage: airlock status | airlock open <code>'], code: 2 },
  ],
}],
```

Die Reihenfolge zählt: Die letzte Regel ohne `args` fängt alles ab, was oben nicht passte. Der Status zeigt die Tür als offen, wenn das Flag gesetzt ist **oder** der Schritt `s1-open` gelöst ist: `{ any: [{ flag: 'airlock-open' }, { stepDone: 's1-open' }] }`. Das deckt den Fall ab, dass ein Spielstand wiederhergestellt wurde: Das Flag ist dann verloren, der Schritt aber gelöst.

Jedes gelesene Flag muss von irgendeiner Regel gesetzt werden. Der Validator prüft das.

## Schritte, Feedback, Evidence

**Schritt** (`steps[]`):

| Feld | Bedeutung |
|---|---|
| `id`, `title` | Eindeutige Id, Titel fürs HUD. |
| `brief` | Aufgabe, ohne Lösung. |
| `hints` | Genau drei Hinweise. Der dritte ist meist `Tippe: <Befehl>`. |
| `teaches` | Befehle, die im Cheatsheet freigeschaltet werden. |
| `why` | Warum der Befehl auf echten Systemen wichtig ist. |
| `solution?` | Lösungszeile, falls sie vom dritten Hinweis abweicht. Sonst gilt der dritte Hinweis ohne `Tippe: `. `rollback` baut damit den Stand nach. |
| `needs?` | Dateien, ohne die der Schritt nicht lösbar ist. Fehlen sie oder sind leer, verweist Alex auf `rollback`. |
| `done` | Die Siegbedingung. Wird nach jeder eingegebenen Zeile geprüft. |
| `effects?` | `{ fx, cam?, sound? }`: bleibende Reaktionen der 3D-Welt. |
| `setDisks?` | Ersetzt die Tabelle von `df`, wenn der Schritt gelöst ist. |
| `mistakes?` | `{ when, say }`: typische Fehler. Die erste passende Zeile spricht TUX-9. |
| `radio?` | Funkspruch nach dem Lösen. |

**Feedback** (`feedback[]`): `{ id, when, pulse?, sound? }`. Kurze Reaktion der Welt auf etwas, das keinen Schritt löst, zum Beispiel ein falscher Code. Darf beliebig oft auslösen.

**Evidence** (`evidence[]`): `{ id, label, found, radio }`. Optionaler Beweis. Blockiert nie den Fortschritt.

### Sprachclips

Die Schlüssel für die Clips unter `public/voice/<schlüssel>.mp3`. `scripts/voice-lines.ts` erzeugt daraus `voice-src/lines.json`:

| Schlüssel | Text |
|---|---|
| `s<sektor>-intro` | `intro` |
| `s<sektor>-outro` | `outro` |
| `s<sektor>-radio-intro`, `s<sektor>-radio-outro` | `radioIntro`, `radioOutro` |
| `<stepId>-why` | `why` des Schritts |
| `<stepId>-radio` | `radio` des Schritts |
| `<evidenceId>` | `radio.text` der Evidence |

`s<sektor>` ist die Zahl aus `sector`, nicht die `id` des Szenarios. Das Spiel spielt außerdem `<stepId>-brief` für `brief`. `voice-lines.ts` erzeugt dafür keine Zeilen, es gibt also keine Clips dazu. Ohne Clip läuft alles als Text.

Die Ids für `fx`, `pulse` und `sound` stammen aus `src/world/api.ts` und `src/audio/api.ts`. Der Validator kennt sie aus den Listen in `validate.ts`. Ändern sich die Typen dort, schlägt `tsc` an dieser Stelle fehl, bis die Listen angepasst sind.

## Neues Szenario anlegen

1. Datei unter `src/game/scenarios/` anlegen, z. B. `my-episode.ts`, mit `export const myEpisode: Scenario = { format: 1, ... }`. Nur den Typ importieren: `import type { Scenario } from '../scenario/schema';`.
2. Eine Station daraus machen: `export const stationN = compileScenario(myEpisode);` (wie `src/game/station1.ts`).
3. Die Station anmelden. Das Array steht in `src/game/game.ts`: `export const STATIONS: Station[] = [station1, station2, station3];`. Dort kommt auch der Import hin. `scripts/voice-lines.ts` hat eine eigene Liste der Stationen, wenn Sprachzeilen entstehen sollen. Die Tests in `tests/shell/stations.test.ts` importieren die Stationen ebenfalls einzeln.
4. Texte schreiben, `needs` und `hints` prüfen, Sprachzeilen mit `node scripts/voice-lines.ts` neu erzeugen.

`sector` wählt den Ort in der 3D-Welt. Mehr als drei Sektoren braucht Änderungen an der Welt, nicht am Format.

## Prüfen und testen

```sh
npx tsc --noEmit        # Typen, auch die Listen der Effekt-Ids
npm test                # alle Tests
```

`validateScenario(x)` liefert eine Liste von Meldungen mit Pfad, zum Beispiel:

```
steps[3].done.any[1]: unknown condition (keys: bogus; expected one of all, any, ...)
steps[5].effects[0].fx: unknown fx id "S1_NOPE"
steps[9].done.flag: flag "never-set" is never set by any command rule
steps[2].needs[1]: "/home/operator/gone.txt" does not exist in system.fs at the start
```

Geprüft werden: Formatversion, Pflichtfelder und Typen, eindeutige Ids (Schritte, Feedback, Evidence zusammen), genau drei Hinweise, `stepDone` auf vorhandene Schritte, gelesene Flags werden gesetzt, `needs` zeigt auf Dateien in `system.fs`, reguläre Ausdrücke sind gültig, `fx`, `pulse` und `sound` sind bekannt, jede Bedingung hat genau einen Hauptschlüssel.

`needs` wird gegen den Anfangszustand geprüft. Eine Datei, die erst im Spiel entsteht, darf dort nicht stehen.

Als Vorlage für Tests: `tests/game/scenario.test.ts`. Er spielt Station 1 samt JSON-Kopie durch, testet jede Bedingung, den Befehl `airlock` und ein zweites Mini-Szenario, das nur aus Daten besteht.

## Grenzen

Station 1 ist vollständig im Format. Die Stationen 2 und 3 sind noch handgeschrieben. Folgendes, das sie benutzen, kann das Format heute nicht ausdrücken:

- **Programme und Skripte.** Station 2 legt mit `shell.registerProgram('repair-shutters', ...)` ein Programm an und verknüpft es über `program: 'repair-shutters'` mit einer Datei. Ein Szenario kennt weder `registerProgram` noch das Feld `program` an Dateiknoten. Auch die Prüfung `c.programs.some(...)` (Programm mit Id lief mit Exit 0) fehlt. `ran` sieht nur Befehlsnamen.
- **Nebenwirkungen eines Befehls auf das Dateisystem.** Der Befehl `vault unlock` entfernt `/opt/vault/SEALED` und schreibt Skript und MANIFEST (`fs.remove`, `fs.writeFile`). Regeln können nur Flags setzen.
- **Berechnete Ausgaben.** `vault` zählt, wie viele der drei Schlüsselteile stimmen ("2/3 fragments valid"), und wandelt das Argument vorher in Großbuchstaben. Es gibt nur `{{argN}}` als Platzhalter und `{ if, then, else }`, keine Berechnung.
- **Listen variabler Länge.** `systemctl status reactor` zählt je nach Zustand eine wechselnde Zahl von Fehlerzeilen auf. Eine `OutputLine` erzeugt immer genau eine Zeile.
- **sudo und Passwort.** Station 3 setzt `sudoPassword` in den Shell-Optionen und `systemctl` unterscheidet über `root`, ob `sudo` benutzt wurde. `system` kennt kein `sudoPassword`, und Regeln können `root` nicht prüfen. Der Befehl `systemctl` selbst (mehrere Unterbefehle, Zustand aus Prozessen, Dateien und Flags) lässt sich nur mit viel Dopplung abbilden.
- **Archive.** `archive` an Dateiknoten (`tar -x`, `unzip`) fehlt. Station 3 hat ein `.tar.gz` mit Inhalt.
- **`tail -f`.** `follow` an Dateiknoten (nachlaufende Logzeilen) fehlt, ebenso die Anzeigegröße `size` (Station 3: Archive mit angezeigten Megabyte-Größen).
- **Prüfungen auf stdout eines einzelnen Befehls.** Station 2 verlangt, dass ein Befehl weniger als 20 Zeilen ausgibt, und reagiert, wenn `cat` mehr als 100 Zeilen ausgibt. Station 3 prüft die Ausgabe von `wc` mit `\b42\b` und die von `grep -c` mit einem Muster auf der ganzen Ausgabe, und `du` nur bei Exit 0. `printed` ist ein Teiltext ohne Exit-Code, und `all` bindet nicht an einen einzelnen Befehl.
- **Argument-Muster ohne Flags.** Station 3 benutzt `/^-[a-z0-9]*f/i` und `/^-[a-zA-Z]*l/`. Regeln mit `i`-Flag gehen nur über eine Zeichenklasse.
- **Eigener Zustand zusätzlich zu Flags.** Alle drei Stationen halten genau einen booleschen Zustand pro Station (`vaultOpened`, `reactorRestarted`). Das deckt ein Flag ab. Andere Zustände, etwa Zähler, gibt es nicht.
- **`onDone` jenseits von `setDisks`.** Station 3 benutzt nur `setDisks`, das ist abgedeckt. Neue Seiteneffekte (Prozesse starten oder entfernen, Dateien schreiben) beim Lösen eines Schritts wären nicht möglich.
- **`orBelow` als Präfix.** Station 1 prüfte früher `cwd.startsWith('/srv/storage')`. `orBelow` prüft den Pfadanfang mit Trennzeichen. Das verhält sich gleich, außer für Verzeichnisse wie `/srv/storage2`, die es in Station 1 nicht gibt.
