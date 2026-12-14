# Roh-Assets über Git LFS

Ziel: Die Rohdaten (`models-src/*.glb`, `voice-src/**/*.mp3`) liegen nicht mehr als normale Blobs im
Repository, sondern als LFS-Objekte. Die ausgelieferten Dateien unter `public/` bleiben normale
Git-Dateien, damit `npm run build` ohne LFS funktioniert.

Stand heute: rund 7 MB Modelle und 26 MB Sprach-Rohdaten. Git LFS ist auf dem Entwicklungsrechner
noch nicht installiert, deshalb ist das hier eine Anleitung und keine aktive Konfiguration.

## Voraussetzungen

- Git LFS (`brew install git-lfs`)
- Schreibrechte auf `arn0ld87/data-breach`; das LFS-Kontingent des GitHub-Kontos reicht für die Daten

## Schritte

1. LFS einrichten:
   ```bash
   git lfs install
   ```
2. Vorlage aktivieren:
   ```bash
   cp docs/gitattributes-lfs.template .gitattributes
   ```
3. Vorhandene Dateien in LFS-Zeiger umwandeln, ohne die Historie umzuschreiben:
   ```bash
   git add --renormalize models-src voice-src
   ```
4. Committen:
   ```bash
   git add .gitattributes && git commit -m "chore: track raw models and voice takes with Git LFS"
   ```

## Überprüfung

```bash
git lfs ls-files
```

Erwartet: je eine Zeile pro `.glb` unter `models-src/` und pro `.mp3` unter `voice-src/`.

## Hinweise

- Die alten Blobs bleiben in der Historie. Wer das Repository wirklich verkleinern will, braucht
  `git lfs migrate import --include="models-src/*.glb,voice-src/**/*.mp3"`. Das schreibt die
  Historie um und verlangt einen Force-Push, also nur nach Absprache.
- Alternative ohne LFS: Rohdaten auf ein externes Laufwerk oder einen Bucket auslagern und nur
  `voice-src/lines.json` sowie `scripts/` im Repository halten. Die Sprachclips lassen sich daraus
  mit fish.audio neu erzeugen, die Modelle nicht.
