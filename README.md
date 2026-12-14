# Data Breach · Facility 09

Ein 3D-Lernspiel im Browser: Du läufst in First-Person durch eine havarierte Serveranlage und reparierst sie
mit echten Linux-Befehlen. Jeder Befehl verändert die 3D-Welt – Schleusen fahren auf, Strombrücken zünden,
eine Rogue-Drohne stürzt ab, sobald ihr Prozess per `kill -9` beendet ist.

Der Name: Das Spiel heißt **Data Breach**, das Repository `arn0ld87/data-breach`, das npm-Paket `data-breach`
und die Mac-App „Data Breach" (Bundle-ID `dev.alex-schneider.databreach`). Bis Dezember 2026 hieß es
„Kernel Breach"; Spielstände aus dem Browser werden beim ersten Start übernommen.

## Dokumentation

- [docs/LOESUNG.md](docs/LOESUNG.md) – Komplettlösung aller 28 Schritte (Spoiler)
- [docs/WORLD_SPEC.md](docs/WORLD_SPEC.md) – Aufbau der 3D-Welt, Maße, Objekt-IDs und Effekte
- [docs/SCENARIO_FORMAT.md](docs/SCENARIO_FORMAT.md) – Missionen als Daten: Format, die drei Stationen als Beispiele, neue Szenarien anlegen
- [docs/GIT_LFS.md](docs/GIT_LFS.md) – Roh-Assets (Modelle, Sprachaufnahmen) über Git LFS verwalten

## Voraussetzungen

- Node.js und npm (entwickelt mit Node 26)
- Für die Mac-App: macOS 26 oder neuer mit Swift 6.2 (Xcode-Kommandozeilenwerkzeuge)
- Für `npm run qa`: einmalig `npx playwright install chromium`

## Starten

```bash
npm install
npm run dev
```

Dann die angezeigte Adresse öffnen (Standard: http://127.0.0.1:5173). Produktions-Build: `npm run build`, Vorschau: `npm run preview`.

## Native Mac-App

```bash
cd macos && ./build.sh --open
```

Baut das Spiel (`npm run build`), packt `dist/` in eine SwiftUI-App mit WKWebView und installiert sie nach
`~/Applications/Data Breach.app`. Die App läuft ohne Server und ohne Netz. `./build.sh --selftest` startet das
Spiel einmal und prüft WebGL, Mausfang (Pointer Lock), Ton und Spielstand. Der Mausfang nutzt zwei
WebKit-Delegate-Methoden, die nicht in den öffentlichen Headern stehen: gut für den eigenen Mac, nicht für den Mac App Store.

## Durchlauf filmen

```bash
node qa/record-run.mjs &          # öffnet das Spiel in Chromium und filmt die Seite
python3 qa/play-agent-desktop.py  # spielt vom Menü bis zum Sieg
touch qa/recording/STOP           # beendet die Aufnahme -> qa/recording/run.webm
```

Menü, Terminal und alle Befehle tippt `agent-desktop press`. Das Zeichen `|`, Strg+C und die gehaltenen
Lauftasten übernimmt das Aufnahme-Skript, weil `agent-desktop` sie an ein Fenster im Hintergrund nicht senden kann.

## Geschichte und Figuren

Facility 09 gehört zur Rechenwerk Ostwind GmbH; die Figuren stammen aus „Staffel Zwei" (`linux-mac`).
Du bist der Azubi in der Nachtschicht. Alex (Leiter IT-Betrieb, als 3D-Scan des echten Alex, `public/models/alex.glb`) läuft mit, gibt Tipps und erklärt jeden Befehl, Micha sitzt im Leitstand fest
und hat READMEs und Notizen hinterlassen. In den Dateisystemen liegen drei optionale Belege dazu, wer das Update
unter RW-1042 eingespielt hat (Timo Kessler), was Margit Ostwind wirklich freigegeben hatte und dass Nadia Brem
gewarnt hat. Die Belege blockieren nichts; der Sieg-Bildschirm zählt sie.

## Steuerung

| Taste | Aktion |
|---|---|
| `W A S D` / Pfeile, `Shift` | Bewegen, Rennen |
| Maus (Klick aktiviert Pointer-Lock) | Umsehen |
| `E` | Terminal oder Objekt benutzen |
| `TAB` | Cyber-Deck: Terminal der aktuellen Station, überall |
| `T` bzw. `hint` im Terminal | Gestufter Tipp von Alex |
| `H` / `F1` | Lern-Cheatsheet |
| `M` | Ton an/aus |
| `ESC` | Terminal schließen, ohne Maus-Fang: Menü |

Im Terminal: `TAB` vervollständigt, `↑`/`↓` Verlauf, `Strg+C` Abbruch, `Strg+L` leeren, `man <befehl>`, `help`, `mission`.

## Kampagne

| Sektor | Thema | Befehle | 3D-Reaktionen |
|---|---|---|---|
| 1 Storage Bay | Grundlagen | `pwd ls cd cat ls -a mkdir cp mv man` | Tastenfeld, Strombrücke, Schleuse |
| 2 Security Hub | Rechte & Suche | `grep find \| tail head chmod ./skript` | Schlüsselfragmente, Tresor, Sicherheitsschotts |
| 3 Core Reactor | Prozesse & System | `tail -f ps kill sudo df du rm wc tar systemctl` | Drohnen-Absturz, Rack kühlt ab, Backup, Reaktor stabil |

Dazu ein freies **Sandbox-Terminal** (Hauptmenü) mit zehn Übungsaufgaben. Fortschritt, freigeschaltete Befehle und
die Dateisysteme der Stationen liegen in `localStorage`.

## Projektstruktur

```
index.html              Einstieg
src/main.ts             Verdrahtung: Welt, Audio, UI, Spiel
src/shell/              Virtuelles Linux: Dateisystem, Bash-Parser, ~70 Befehle, man-Seiten (rein, ohne DOM)
src/world/              Three.js-Welt: Sektoren, Spieler/Kollision, Effekte, Begleiter Alex, Logos (alles prozedural)
src/audio/              Prozedurales WebAudio: Effekte, Sirene, Ambient
src/game/               Stationen (Dateisysteme + Missionsschritte), Spiellogik, Spielstand, Cheatsheet, Sandbox
src/ui/                 Terminal-Ansicht, HUD, Menü, Cheatsheet, Sprechblase von Alex
public/voice/           Stimme von Alex (MP3, erzeugt mit fish.audio)
macos/                  Native Mac-App (Swift-Package, WKWebView-Hülle, build.sh)
scripts/voice-lines.ts  Erzeugt die Sprechzeilen aus den Spieltexten
scripts/rig-transfer.mjs  Überträgt das Skelett des alten Scans auf ein neues Alex-Modell
models-src/, voice-src/ Rohdaten: Modell-Originale und unbearbeitete Sprachaufnahmen
docs/                   Komplettlösung, Welt-Spezifikation, Szenario-Format, Git-LFS-Anleitung
tests/shell/            Vitest-Tests der Shell-Engine inkl. Lösungsweg aller Stationen
tests/game/             Vitest-Tests der Spiellogik ohne Browser: Durchläufe, Alternativen, Sackgassen, Spielstand
qa/run-qa.mjs           End-to-End-QA mit Playwright (Screenshots unter qa/screenshots/)
```

Die Module sprechen nur über Verträge miteinander: `src/shell/types.ts`, `src/world/api.ts`, `src/audio/api.ts`.
Neue Missionen entstehen rein deklarativ in `src/game/station*.ts` (Dateisystem, Schritte mit `check`, Tipps, Effekte).

## Tests

```bash
npm test          # Shell-Engine, Lösungswege aller Stationen, Spiellogik (tests/shell, tests/game)
npm run typecheck
npm run qa        # Playwright: kompletter Durchlauf im Headless-Chromium mit Screenshots
npm run build     # Typecheck + Produktions-Build nach dist/
```

`npm run qa` startet seinen eigenen Dev-Server (Port 5187, änderbar über `QA_PORT`).

## Stimme neu erzeugen (optional)

Die Clips liegen fertig im Repository. Nach Textänderungen:

```bash
node scripts/voice-lines.ts
python3 ~/.claude/skills/fish-audio/scripts/fish_tts.py --env-file <pfad>/.env --voice FISH_VOICE_ALEX --lines voice-src/lines.json --outdir voice-src/alex-raw/
for f in voice-src/alex-raw/*.mp3; do ffmpeg -y -i "$f" -ac 1 -b:a 72k -af loudnorm=I=-18:TP=-2 "public/voice/$(basename "$f")"; done
node scripts/voice-lines.ts manifest
```

Ohne Clips läuft das Spiel unverändert mit Text. Soundeffekte, Sirene und Ambient sind vollständig prozedural (WebAudio).
Die Stimme von Alex wurde mit fish.audio erzeugt.
