# Szenario-Format

Eine Mission (Station) als reine Daten. Kein Code, keine Closures. Ein Szenario ist ein Objekt vom Typ `Scenario` und übersteht `JSON.parse(JSON.stringify(x))` unverändert. Es kann in einer `.ts`-Datei, in einer `.json`-Datei oder in einem Editor entstehen.

Referenz-Beispiele: alle drei Stationen. Station 1 in [`src/game/scenarios/storage-bay.ts`](../src/game/scenarios/storage-bay.ts), Station 2 in [`security-hub.ts`](../src/game/scenarios/security-hub.ts), Station 3 in [`core-reactor.ts`](../src/game/scenarios/core-reactor.ts).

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
  system: { hostname, user, home, env?, disks?, processes?, sudoPassword?, fs },
  commands?: [ ... ],     // eigene Befehle, z. B. airlock, vault, systemctl
  programs?: [ ... ],     // was eine Datei tut, wenn man sie ausführt
  steps: [ ... ],         // Ziele, mindestens eins
  feedback?: [ ... ],     // Reaktionen der Welt auf Fehlversuche
  evidence?: [ ... ],     // optionale Beweise
};
```

`compileScenario` prüft zuerst mit `validateScenario` und wirft bei Fehlern einen `Error` mit allen Meldungen. Die Flags (siehe unten) gehören zur kompilierten Station und werden bei jedem Aufruf von `shellOptions()` zurückgesetzt. Das entspricht den Modulvariablen, die die Stationen früher von Hand hielten.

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
| `{ record }` | Ein einzelner Befehl der Zeile besteht alle Tests in `record` (siehe unten). | `{ record: { name: ['wc'], code: 0, stdout: { matches: '\\b42\\b' } } }` |
| `{ program, code? }` | Die Datei mit dieser Programm-Id wurde ausgeführt, optional mit diesem Exit-Code. | `{ program: 'repair-shutters', code: 0 }` |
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

Reguläre Ausdrücke stehen als String in den Daten und werden einmal kompiliert. Flags gibt es nur in `record` (siehe unten).

`all` und `any` verknüpfen Aussagen über die ganze Zeile. Sie binden nicht an einen einzelnen Befehl der Zeile. Dafür gibt es `record`.

### `record`: mehrere Tests an einem Befehl

Die Zeile `echo ja; ls /nope` hat zwei Befehle. `all: [{ ran: ['echo'] }, { ran: ['ls'], code: 2 }]` ist wahr, weil irgendein Befehl `echo` war und irgendein anderer scheiterte. `record` verlangt, dass **derselbe** Befehl alles erfüllt. Alle Schlüssel sind optional, mindestens einer muss da sein:

| Schlüssel | Bedeutung |
|---|---|
| `name` | Der Befehlsname ist einer dieser. |
| `code`, `notCode` | Exit-Code ist gleich, oder ist ungleich. |
| `arg` | Irgendein Argument passt auf den regulären Ausdruck. |
| `args` | Positionstests wie in Regeln: `[{ arg: 0, is: ['restart', 'start'] }]`. |
| `stdout` | Tests auf die Ausgabe des Befehls, siehe unten. |
| `flags` | Flags für `arg` und `stdout.matches`: `i`, `m`, `s`, `u`. |

`stdout` kennt `contains`, `lacks` (Text fehlt), `matches` (regulärer Ausdruck), `trim` (Tests laufen auf dem getrimmten Text) und `lines: { lt?, gt? }`. `lines` zählt die Teile, in die ein Zeilenumbruch den Text zerlegt. `lt: 20` heißt weniger als 20, `gt: 100` mehr als 100.

Beispiele aus Station 2 und 3:

```ts
// Station 2: Fragment A steht in der Ausgabe, und die Ausgabe ist kurz (kein cat der ganzen Datei)
{ record: { stdout: { contains: 'KEYFRAG_A=K9X', lines: { lt: 20 } } } }

// Station 3: tail mit -f in beliebiger Schreibweise, ohne Fehler. Das i-Flag gilt nur für diesen Test.
{ record: { name: ['tail'], code: 0, arg: '^-[a-z0-9]*f', flags: 'i' } }

// Station 3: grep -c hat 42 gezählt. Die Ausgabe "datei:42" oder "42" passt, mit Leerraum drumherum auch.
{ record: { name: ['grep', 'egrep', 'fgrep'], stdout: { matches: '^(.*:)?42$', trim: true } } }

// Station 3: ein fehlgeschlagenes systemctl restart oder start
{ record: { name: ['systemctl'], notCode: 0, args: [{ arg: 0, is: ['restart', 'start'] }] } }
```

### `program`: eine Datei lief

`{ program: 'repair-shutters', code: 0 }` prüft, ob eine Datei mit `program: 'repair-shutters'` (siehe Dateisystem) ausgeführt wurde. Ohne `code` zählt jeder Exit-Code. `ran` sieht nur Befehlsnamen, `program` sieht auch `./skript` und `bash skript`.

Innerhalb von Szenario-Befehlen gilt `evaluateStatic`: Es gibt keine eingegebene Zeile. `printed`, `output`, `used`, `ran`, `record`, `program`, `raw`, `fact` und `killed` sind dort `false`. `not` darum davon `true`. Dateisystem, Prozesse, Flags und Schritte funktionieren normal.

## Dateisystem

`system.fs` beschreibt die Kinder von `/`. Ein Knoten ist:

- ein **String**: Datei mit diesem Inhalt, Besitzer ist der Szenario-Benutzer, Modus 644.
- `{ content, owner?, group?, mode?, program?, archive?, follow?, size? }`: Datei mit Rechten. `type: 'file'` darf dabei stehen, muss aber nicht. Ein Knoten mit `content` und ohne `type` ist eine Datei.
- `{ type: 'dir', children, owner?, group?, mode? }`: Verzeichnis.
- `{ type: 'log', seed, lines, host, templates, inject?, follow?, owner?, mode? }`: erzeugtes Log.

Die Zusatzfelder einer Datei:

| Feld | Bedeutung |
|---|---|
| `program` | Id eines Programms aus `programs`. Wer die Datei ausführt, ruft dieses Programm auf. Für `./datei` braucht sie das x-Bit. |
| `archive` | Die Datei ist ein Archiv. `tar -x` und `unzip` legen diese Einträge an. Die Einträge sind Knoten wie unter `fs`, auch verschachtelt. |
| `follow` | Zeilen, die `tail -f` nach und nach anhängt. |
| `size` | Angezeigte Größe in Bytes für `ls -l` und `du`. Der Inhalt bleibt kurz. |

Ein Log-Knoten wird mit `makeLog` aus `loggen.ts` gebaut. Gleicher `seed` ergibt immer dieselbe Datei. In `templates` stehen Vorlagen mit `{n}` (Zahl), `{ip}` und `{user}`. `inject` setzt feste Zeilen an einen 0-basierten Index, etwa die eine Zeile, die der Spieler finden muss.

```ts
'update.log': {
  type: 'log', seed: 11, lines: 60, host: 'storage-bay',
  templates: ['updater[{n}]: verifying signature ... ok', 'airlockd[377]: heartbeat ok'],
  inject: { 20: 'updater[4411]: change RW-1042 requested by tkessler via fernwartung, target 9.4.1' },
},
```

Ohne `owner`, `mode` und `follow` wird das Log zur einfachen Datei, wie ein String.

Beispiel aus Station 3: ein Archiv mit angezeigter Größe, dessen Inhalt `tar -xzf` auspackt, und ein Core-Dump, der nur groß aussieht.

```ts
'core_backup.tar.gz': {
  owner: 'root', content: 'gzip compressed data\n', size: 4_812_332,
  archive: { core: { type: 'dir', children: {
    'reactor.conf': 'MODE=stable\nRINGS=synchronized\nFLUX_LIMIT=0.82\nFAILSAFE=on\n',
    'firmware.bin': { content: 'FW 9.4.0 stable\n', size: 2_097_152 },
  } } },
},
'rogue_daemon.core': { content: 'ELF core dump\n', owner: 'root', size: 12_777_527_706 },
```

`system` kennt außerdem `env`, `disks` (Tabelle für `df`) und `processes` (`pid`, `user`, `command`, optional `cpu`, `mem`, `tty`, `stat`, `ignoresTerm`, `protected`). Mit `sudoPassword` fragt `sudo` nach diesem Passwort (Station 3: `sudoPassword: 'kernel09'`). Ohne das Feld braucht `sudo` keins.

## Szenario-Befehle

Ein Befehl, den es nur in diesem Szenario gibt, etwa ein Gerätetool. Er hat einen Namen, eine man-Seite, einen `usage`-Text und eine Liste von Regeln. Die Regeln werden von oben nach unten geprüft, die erste passende antwortet. Passt keine, kommt `usage` mit Exit-Code 2.

Eine Regel hat:

- `args`: Tests auf die Argumente (Index 0 ist das erste Argument nach dem Namen). `{ arg: 0, is: 'open' }` oder `is: ['a', 'b']`, `{ arg: 1, missing: true }` (fehlt oder leer), `{ arg: 1, digits: '7391' }` (die Ziffern des Arguments ergeben diese Zahl, "73-91" passt). Zwei Zusätze:
  - `ignoreCase: true` bei `is`: Groß- und Kleinschreibung zählt nicht. Station 2: `{ arg: 1, is: 'K9X-7QM-T4Z', ignoreCase: true }`.
  - `part: { sep, index }` bei jedem Test: Das Argument wird an `sep` zerlegt, getestet wird nur Teil `index` (leer, wenn es ihn nicht gibt). `{ arg: 1, part: { sep: '-', index: 1 }, is: '7QM' }` prüft den mittleren Teil von `A-B-C`.
- `root`: `true` heißt, die Regel gilt nur mit `sudo`, `false` nur ohne. Station 3: `systemctl restart` ohne `sudo` bekommt "Access denied".
- `when`: eine Bedingung (statisch, siehe oben).
- `values`: berechnete Zahlen für den Text, siehe unten.
- `output`: Zeilen, mit `\n` verbunden. Eine Zeile ist ein String oder `{ if, then, else? }`. Fehlt `else` und die Bedingung gilt nicht, entfällt die Zeile. So wächst die Ausgabe mit dem Zustand.
- `code`: Exit-Code, Standard 0.
- `set`: Flags, die gesetzt werden, wenn diese Regel antwortet.
- `actions`: Änderungen am Dateisystem, der Reihe nach, wenn diese Regel antwortet.

### Platzhalter und Werte

Im Text einer Zeile steht `{{arg0}}`, `{{arg1}}` ... für das jeweilige Argument (leer, wenn es fehlt) und `{{name}}` für einen Wert der Regel. Danach dürfen Umwandlungen folgen, mit `|` verkettet:

| Umwandlung | Wirkung |
|---|---|
| `upper`, `lower` | Groß- oder Kleinbuchstaben. |
| `strip:ENDUNG` | Entfernt `ENDUNG` am Ende, einmal und nur, wenn sie da ist. |

Station 3: `Unit {{arg1|strip:.service}}.service could not be found.` macht aus `foo.service` den Text `Unit foo.service could not be found.`

`values` rechnet aus den Argumenten. Heute gibt es einen Ausdruck: `{ matches: [Argumenttests] }` ergibt, wie viele der Tests gelten. Station 2 zählt so die richtigen Schlüsselteile:

```ts
{
  args: [{ arg: 0, is: 'unlock' }],
  values: { good: { matches: [
    { arg: 1, part: { sep: '-', index: 0 }, is: 'K9X', ignoreCase: true },
    { arg: 1, part: { sep: '-', index: 1 }, is: '7QM', ignoreCase: true },
    { arg: 1, part: { sep: '-', index: 2 }, is: 'T4Z', ignoreCase: true },
  ] } },
  output: ['vault-01: ACCESS DENIED ({{good}}/3 fragments valid)'],
  code: 1,
}
```

Zeilen mit fehlendem `else` ersetzen Schleifen. Station 3 zeigt unter `systemctl status` je einen Fehler pro Zeile, aber nur die, die gerade gelten:

```ts
{ if: { process: 'rogue_daemon' }, then: '      fault: rogue_daemon still running (drone control hijacked)' },
{ if: { process: 'heat_miner' },   then: '      fault: heat_miner still running (rack 7 overheating)' },
```

### Aktionen

Eine Aktion ist genau eines von:

| Aktion | Wirkung |
|---|---|
| `{ write: Pfad, content, mode?, program? }` | Legt die Datei an oder überschreibt sie. Fehlende Ordner entstehen. |
| `{ append: Pfad, content }` | Hängt Text an. Die Datei entsteht, wenn sie fehlt. |
| `{ remove: Pfad }` | Entfernt Datei oder Verzeichnis. |

Station 2: Der richtige Schlüssel öffnet den Tresor. Das entfernt `SEALED` und legt Skript und Manifest an.

```ts
set: ['vault-open'],
actions: [
  { remove: '/opt/vault/SEALED' },
  { write: '/opt/vault/repair_shutters.sh', content: SCRIPT_BODY, mode: 0o644, program: 'repair-shutters' },
  { write: '/opt/vault/MANIFEST', content: 'repair_shutters.sh  Notfall-Skript Schotts (sec-team)\n' },
],
```

Aktionen laufen nach `set`. Sie ändern das Dateisystem der Shell und landen darum im Spielstand. Flags landen nicht darin.

## Programme

Ein Programm beschreibt, was eine Datei tut, wenn man sie ausführt. Es hat eine `id`, Regeln wie ein Befehl und optional `usage` für den Fall, dass keine Regel passt (Exit-Code 2, ohne `usage` leere Ausgabe). Eine Datei verweist mit `program: id` darauf, ebenso eine `write`-Aktion.

```ts
programs: [{
  id: 'repair-shutters',
  rules: [{ output: [
    '[1/3] Hydraulikdruck pruefen ........ ok (212 bar)',
    '[2/3] Verriegelung loesen ........... ok',
    '[3/3] Segmente auffahren ............ 1 2 3 4 5 6',
    'shutterctl: all segments OPEN',
  ] }],
}],
```

Programmregeln können alles, was Befehlsregeln können: `args`, `root`, `when`, `set`, `actions`. Ob das Programm lief, sagt die Bedingung `program`. Station 2 löst den letzten Schritt mit `{ program: 'repair-shutters', code: 0 }`.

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

Jedes gelesene Flag muss von irgendeiner Regel gesetzt werden, auch von einer Programmregel. Der Validator prüft das.

Vollständig durchgespielt sind `vault` in Station 2 (Statusfall, falsche und richtige Schlüssel, Aktionen, Werte) und `systemctl` in Station 3 (mehrere Unterbefehle, Zustand aus Prozessen und Dateien, `root`, `strip`).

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
| `needs?` | Dateien, ohne die der Schritt nicht lösbar ist. Fehlen sie oder sind leer, verweist Alex auf `rollback`. Erlaubt sind Dateien aus `system.fs` und Dateien, die eine Regel mit `write` anlegt. |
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

Geprüft werden: Formatversion, Pflichtfelder und Typen, eindeutige Ids (Schritte, Feedback, Evidence zusammen), genau drei Hinweise, `stepDone` auf vorhandene Schritte, gelesene Flags werden gesetzt, reguläre Ausdrücke samt Flags sind gültig, `fx`, `pulse` und `sound` sind bekannt, jede Bedingung hat genau einen Hauptschlüssel.

Dazu kommen die Teile für Programme und Berechnung:

- Jeder Verweis auf ein Programm (`program` an einer Datei, in einer `write`-Aktion, in einer Bedingung) trifft eine Id aus `programs`. Programm-Ids sind eindeutig.
- Jeder Platzhalter ist `{{argN}}` oder ein Wert der Regel. Umwandlungen sind `upper`, `lower` oder `strip:ENDUNG`.
- Ein Archiv ist ein Objekt aus gültigen Dateisystem-Knoten. Auch die Einträge werden geprüft.
- Aktionen haben genau einen Typ, einen absoluten Pfad und nur die erlaubten Felder.
- `record`, `stdout` und `args` kennen nur die dokumentierten Schlüssel. `flags` sind `i`, `m`, `s`, `u`. `g` ist verboten, weil es einen Zustand mitbringt.

`needs` wird gegen den Anfangszustand geprüft. Eine Datei, die erst im Spiel entsteht, darf dort nur stehen, wenn eine Regel sie mit `write` oder `append` anlegt. Sonst meldet der Validator `does not exist in system.fs at the start and no rule writes it`.

Als Vorlage für Tests: `tests/game/scenario.test.ts`. Er spielt alle drei Szenarien samt JSON-Kopie durch (Station 3 mit der Passwortabfrage von `sudo`), testet jede Bedingung, jede Regelfunktion, jede Aktion, jede Ausgabefunktion und die Fehlerfälle des Validators. Zwei Mini-Szenarien bestehen nur aus Daten.

## Grenzen

Alle drei Stationen sind vollständig im Format, ohne Code und ohne Sonderfälle. Das kann das Format noch nicht:

- **Eigener Zustand außer Flags.** Es gibt nur Flags (an oder aus). Zähler und benannte Werte, die Regeln setzen, fehlen. Keine Station braucht sie.
- **Schrittwirkungen über `setDisks` hinaus.** Beim Lösen eines Schritts kann ein Szenario nur die Tabelle von `df` ersetzen. Prozesse starten oder beenden oder Dateien schreiben geht nur in Regeln, nicht in `onDone`. Keine Station braucht es.
- **Aktionen auf Prozesse und Rechte.** Eine Regel kann Dateien schreiben, anhängen und entfernen. Prozesse starten, beenden, Rechte oder Besitzer ändern kann sie nicht.
- **Rechnen.** `values` kennt nur `matches` (Anzahl erfüllter Argumenttests). Es gibt keine Summen, keine Inhalte aus Dateien als Wert und keine Schleifen. Variable Ausgabe entsteht nur aus fest benannten Zeilen mit Bedingung.
- **Programme sehen nur Argumente und `sudo`.** Weder Standardeingabe noch Arbeitsverzeichnis sind für Regeln lesbar.
- **`record` kennt weder `sudo` noch Standardfehler noch Arbeitsverzeichnis** des Befehls. `ran.arg` und `raw` haben keine Flags.
- **`file` an einem Verzeichnis.** `{ file, executable }` verlangt eine reguläre Datei. Station 2 prüfte früher nur das x-Bit am Pfad. Liegt dort ein Verzeichnis (jemand löscht das Skript und legt ein Verzeichnis gleichen Namens an), zählte das früher als ausführbar, jetzt nicht.
- **Flags sind flüchtig.** Ein geladener Spielstand kennt Flags nicht mehr. Bedingungen, die danach noch stimmen müssen, brauchen `stepDone` als zweiten Weg, wie `OPEN` in Station 2.
- **`orBelow` als Präfix.** `orBelow` prüft den Pfadanfang mit Trennzeichen. Das verhält sich wie früher `cwd.startsWith('/srv/storage')`, außer für Verzeichnisse wie `/srv/storage2`, die es in Station 1 nicht gibt.
- **Listen der Effekt-Ids.** `fx`, `pulse` und `sound` stehen als Kopie in `validate.ts`. Neue Ids der Welt brauchen dort einen Eintrag. `tsc` meldet, wenn die Listen auseinanderlaufen.
