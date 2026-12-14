/**
 * Builds voice/lines.json for the fish.audio TTS script from the game content
 * (sector intros/outros and the "why" explanation of every step) and writes
 * public/voice/manifest.json listing the clips that exist.
 *
 *   node scripts/voice-lines.ts            # write lines.json
 *   node scripts/voice-lines.ts manifest   # write manifest.json from existing mp3s
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { station1 } from '../src/game/station1.ts';
import { station2 } from '../src/game/station2.ts';
import { station3 } from '../src/game/station3.ts';

const OUT = new URL('../public/voice/', import.meta.url);
const SRC = new URL('../voice-src/', import.meta.url);

/** Make shell syntax speakable for a German TTS voice. Order matters (longest first). */
const SPEAK: [RegExp, string][] = [
  [/ls -la/g, 'L S minus L A'],
  [/ls -l/g, 'L S minus L'],
  [/mkdir -p/g, 'M K dir minus P'],
  [/cd \.\./g, 'C D Punkt Punkt'],
  [/ps aux/g, 'P S A U X'],
  [/df -h/g, 'D F minus H'],
  [/du -sh/g, 'D U minus S H'],
  [/rm -rf/g, 'R M minus R F'],
  [/wc -l/g, 'W C minus L'],
  [/tail -f/g, 'tail minus F'],
  [/--help/g, 'minus minus help'],
  [/x-z-f/g, 'X, Z, F'],
  [/du zeigt den Schuldigen/g, 'D U zeigt den Schuldigen'],
  [/ -9\b/g, ' minus neun'],
  [/ -([inrtC])\b/g, ' minus $1'],
  [/\.bashrc/g, 'Punkt bash R C'],
  [/\.ssh/g, 'Punkt S S H'],
  [/\bpwd\b/g, 'P W D'],
  [/\bls\b/g, 'L S'],
  [/\bcd\b/g, 'C D'],
  [/\bcp\b/g, 'C P'],
  [/\bmv\b/g, 'M V'],
  [/\brm\b/g, 'R M'],
  [/\bdf\b/g, 'D F'],
  [/\bwc\b/g, 'W C'],
  [/\bmkdir\b/g, 'M K dir'],
  [/\bchmod\b/g, 'C H mod'],
  [/\bsystemctl\b/g, 'System C T L'],
  [/\bPID\b/g, 'P I D'],
  [/\bTERM\b/g, 'Term'],
  [/TUX-9/g, 'Tux Neun'],
  [/RW-1042/g, 'R W zehn zweiundvierzig'],
  [/9\.4\.0/g, 'neun Punkt vier Punkt null'],
  [/9\.4\.1/g, 'neun Punkt vier Punkt eins'],
  [/Tkessler/g, 'T Kessler'],
  
  [/Facility 09/g, 'Facility Null Neun'],
  [/ mit \/,/g, ' mit einem Schrägstrich,'],
  [/ – /g, ', '],
];

function speak(text: string): string {
  let t = text;
  for (const [re, to] of SPEAK) t = t.replace(re, to);
  return t;
}

if (process.argv[2] === 'manifest') {
  const ids = readdirSync(OUT)
    .filter((f) => f.endsWith('.mp3'))
    .map((f) => f.replace(/\.mp3$/, ''))
    .sort();
  writeFileSync(new URL('manifest.json', OUT), JSON.stringify(ids, null, 1) + '\n');
  console.log(`manifest: ${ids.length} clips`);
} else {
  // Alex walks with the player, so every line is his voice.
  const ALEX = 'FISH_VOICE_ALEX';
  const lines: { id: string; text: string; speed: number; voice?: string }[] = [];
  const radio = (id: string, r?: { text: string }): void => {
    if (r) lines.push({ id, text: `[calm][serious] ${speak(r.text).replace(/README/g, 'Read me')}`, speed: 1.0, voice: ALEX });
  };
  for (const st of [station1, station2, station3]) {
    lines.push({ id: `s${st.sector}-intro`, text: `[friendly][calm] ${speak(st.intro)}`, speed: 1.04, voice: ALEX });
    radio(`s${st.sector}-radio-intro`, st.radioIntro);
    for (const step of st.steps) {
      lines.push({ id: `${step.id}-why`, text: `[friendly][confident] ${speak(step.why)}`, speed: 1.04, voice: ALEX });
      radio(`${step.id}-radio`, step.radio);
    }
    for (const ev of st.evidence ?? []) radio(ev.id, ev.radio);
    lines.push({ id: `s${st.sector}-outro`, text: `[warm][proud] ${speak(st.outro)}`, speed: 1.02, voice: ALEX });
    radio(`s${st.sector}-radio-outro`, st.radioOutro);
  }
  mkdirSync(SRC, { recursive: true });
  writeFileSync(new URL('lines.json', SRC), JSON.stringify(lines, null, 1) + '\n');
  const chars = lines.reduce((n, l) => n + l.text.length, 0);
  console.log(`${lines.length} lines, ${chars} characters`);
}
