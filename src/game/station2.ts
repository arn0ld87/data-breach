import type { Station } from './types.ts';
import { makeLog } from './loggen.ts';
import { countInOutput, printed } from './checks.ts';

const FRAG_A = 'K9X';
const FRAG_B = '7QM';
const FRAG_C = 'T4Z';
const KEY = `${FRAG_A}-${FRAG_B}-${FRAG_C}`;
const SCRIPT = '/opt/vault/repair_shutters.sh';

const README = `=== SECURITY HUB - LAGEBERICHT ===
Beim Absturz hat der Tresor seinen Schluessel in drei Fragmente zerlegt:

  A  steht in /var/log/security/auth.log        (Suchwort: KEYFRAG_A)
  B  liegt als Datei mit der Endung .frag irgendwo im System
  C  wird laufend rotiert. Irgendwo unter /var/log stehen viele
     Eintraege mit KEYFRAG_C - gueltig ist nur der NEUESTE (letzte).

Tresor oeffnen:   vault unlock A-B-C      (Beispiel: vault unlock AAA-BBB-CCC)
Im Tresor liegt das Reparatur-Skript fuer die Sicherheitsschotts.

PS: Margits Freigabe fuer RW-1042 liegt unter ~/freigaben. Alex fragt danach.

 -- Nadia Brem, Datenbankverwaltung (Vertretung Sicherheit)
`;

const SCRIPT_BODY = `#!/bin/bash
# repair_shutters.sh - Notfall-Reparatur der Sicherheitsschotts
# Autor: sec-team Facility 09
# Setzt die Schott-Hydraulik zurueck und faehrt alle Segmente auf.
set -e
echo "[1/3] Hydraulikdruck pruefen"
echo "[2/3] Verriegelung loesen"
echo "[3/3] Segmente auffahren"
shutterctl --all --open
`;

let vaultOpened = false;

export const station2: Station = {
  sector: 2,
  name: 'Security Hub',
  tagline: 'Sektor 2 · Rechte & Suche',
  intro:
    'Der Security Hub. Die Schotts zum Reaktor sind dicht, und das Reparatur-Skript liegt im Tresor. Der Schlüssel dazu ist in drei Fragmente zerfallen – verstreut über hunderte Log-Zeilen. Lies zuerst die README im Home-Verzeichnis.',
  shellOptions: () => {
    vaultOpened = false;
    const sensorInject: Record<number, string> = {
      41: 'keyrotd[880]: rotated KEYFRAG_C=B1W',
      97: 'keyrotd[880]: rotated KEYFRAG_C=M8D',
      163: 'keyrotd[880]: rotated KEYFRAG_C=Q2L',
      228: 'keyrotd[880]: rotated KEYFRAG_C=H6R',
      301: 'keyrotd[880]: rotated KEYFRAG_C=Z0P',
      377: `keyrotd[880]: rotated KEYFRAG_C=${FRAG_C}`,
    };
    return {
      hostname: 'sec-hub',
      user: 'operator',
      home: '/home/operator',
      disks: [
        { filesystem: '/dev/sda1', sizeKb: 41_943_040, usedKb: 22_020_096, mount: '/' },
        { filesystem: '/dev/sdb1', sizeKb: 20_971_520, usedKb: 9_437_184, mount: '/var' },
        { filesystem: 'tmpfs', sizeKb: 2_097_152, usedKb: 2_048, mount: '/tmp' },
      ],
      processes: [
        { pid: 1, user: 'root', command: '/sbin/init', protected: true },
        { pid: 221, user: 'root', command: '/usr/sbin/sshd -D' },
        { pid: 540, user: 'root', command: '/usr/bin/vaultd --sealed', cpu: 0.4 },
        { pid: 880, user: 'root', command: '/usr/bin/keyrotd --interval 600', cpu: 0.1 },
        { pid: 911, user: 'root', command: '/usr/bin/shutterd --locked', cpu: 0.2 },
      ],
      fs: {
        home: {
          type: 'dir',
          owner: 'root',
          children: {
            operator: {
              type: 'dir',
              children: {
                'README.txt': README,
                'notizen.txt': 'MICHAS SPICKZETTEL\ngrep = suchen IN Dateien\nfind = suchen NACH Dateien\n(merk dir das endlich, Micha)\n',
                freigaben: {
                  type: 'dir',
                  children: {
                    'RW-1042.txt':
                      'FREIGABE RW-1042\nGegenstand : Update FacilityOS 9.4.0\nFenster    : Sonntag, 10:00 bis 12:00 Uhr, mit Betrieb vor Ort\nNicht freigegeben: Version 9.4.1, Nachtlauf, Fernwartung ohne Aufsicht\n\n -- Margit Ostwind, Geschaeftsfuehrung\n',
                  },
                },
              },
            },
          },
        },
        var: {
          type: 'dir',
          owner: 'root',
          children: {
            log: {
              type: 'dir',
              owner: 'root',
              children: {
                security: {
                  type: 'dir',
                  owner: 'root',
                  children: {
                    'auth.log': makeLog({
                      seed: 21,
                      lines: 320,
                      host: 'sec-hub',
                      templates: [
                        'sshd[{n}]: Failed password for {user} from {ip} port {n} ssh2',
                        'sshd[{n}]: Accepted publickey for {user} from {ip} port {n} ssh2',
                        'sudo: {user} : TTY=pts/0 ; PWD=/home/{user} ; COMMAND=/usr/bin/systemctl status',
                        'vaultd[540]: seal check ok',
                        'pam_unix(sshd:session): session opened for user {user}',
                        'pam_unix(sshd:session): session closed for user {user}',
                        'sshd[{n}]: Invalid user admin from {ip} port {n}',
                      ],
                      inject: { 186: `vaultd[540]: emergency split: KEYFRAG_A=${FRAG_A} written to audit trail` },
                    }),
                    'door.log': makeLog({
                      seed: 22,
                      lines: 180,
                      host: 'sec-hub',
                      templates: [
                        'doorctl[{n}]: badge {n} accepted at door D{n}',
                        'doorctl[{n}]: badge {n} REJECTED at door D{n}',
                        'shutterd[911]: segment {n} locked',
                        'doorctl[{n}]: tailgating alarm cleared',
                      ],
                    }),
                  },
                },
                'sensor.log': makeLog({
                  seed: 23,
                  lines: 400,
                  host: 'sec-hub',
                  templates: [
                    'sensord[{n}]: motion zone {n} clear',
                    'sensord[{n}]: laser grid recalibrated, drift 0.{n}mm',
                    'sensord[{n}]: temp 2{n} mK above nominal',
                    'camd[{n}]: camera {n} lost sync',
                    'camd[{n}]: camera {n} resync ok',
                  ],
                  inject: sensorInject,
                }),
                'syslog': makeLog({
                  seed: 24,
                  lines: 150,
                  host: 'sec-hub',
                  templates: [
                    'kernel: eth0: link up 10Gbps',
                    'cron[{n}]: (root) CMD (/usr/lib/sa/sa1 1 1)',
                    'systemd[1]: Started Session {n} of user {user}.',
                    'kernel: thermal zone {n}: trip point passed',
                  ],
                }),
              },
            },
          },
        },
        usr: {
          type: 'dir',
          owner: 'root',
          children: {
            share: {
              type: 'dir',
              owner: 'root',
              children: {
                doc: { type: 'dir', owner: 'root', children: { 'LICENSE': 'FacilityOS License v9\n' } },
                misc: {
                  type: 'dir',
                  owner: 'root',
                  children: {
                    '.cache': {
                      type: 'dir',
                      owner: 'root',
                      children: {
                        'beta.frag': `# vault key fragment (auto-dump)\nKEYFRAG_B=${FRAG_B}\n`,
                        'thumbs.db': 'binary\n',
                      },
                    },
                    'magic': 'magic numbers\n',
                  },
                },
              },
            },
          },
        },
        opt: {
          type: 'dir',
          owner: 'root',
          children: {
            vault: { type: 'dir', owner: 'operator', children: { 'SEALED': 'Tresor versiegelt. vault unlock <key>\n' } },
          },
        },
        etc: {
          type: 'dir',
          owner: 'root',
          children: { hostname: 'sec-hub\n', motd: 'Rechenwerk Ostwind GmbH - Facility 09 - Security Hub\n' },
        },
      },
    };
  },
  setup: (shell, hooks) => {
    shell.registerCommand(
      'vault',
      ({ args }) => {
        const open = vaultOpened || hooks.isStepDone('s2-vault');
        const sub = args[0];
        if (!sub || sub === 'status') return { output: `vault-01: ${open ? 'OPEN' : 'SEALED (3 key fragments required)'}`, code: 0 };
        if (sub !== 'unlock') return { output: `vault: unknown subcommand '${sub}'\nusage: vault status | vault unlock A-B-C`, code: 2 };
        if (open) return { output: 'vault-01: already open', code: 0 };
        const key = (args[1] ?? '').toUpperCase();
        if (!key) return { output: 'vault: missing key\nusage: vault unlock A-B-C', code: 2 };
        if (key !== KEY) {
          const parts = key.split('-');
          const good = [FRAG_A, FRAG_B, FRAG_C].filter((f, i) => parts[i] === f).length;
          return { output: `vault-01: ACCESS DENIED (${good}/3 fragments valid)`, code: 1 };
        }
        vaultOpened = true;
        shell.fs.remove('/opt/vault/SEALED');
        shell.fs.writeFile(SCRIPT, SCRIPT_BODY, { mode: 0o644, program: 'repair-shutters' });
        shell.fs.writeFile('/opt/vault/MANIFEST', 'repair_shutters.sh  Notfall-Skript Schotts (sec-team)\n');
        return {
          output: `vault-01: key accepted\nvault-01: bolts retracting ... OPEN\nvault-01: contents released to /opt/vault`,
          code: 0,
        };
      },
      {
        name: 'vault',
        summary: 'control utility for the security hub data vault',
        synopsis: 'vault status | vault unlock KEY',
        description: 'Unlocks vault-01. KEY consists of the three key fragments joined by dashes, in order A-B-C.',
        examples: ['vault status', 'vault unlock AAA-BBB-CCC'],
      },
    );
    shell.registerProgram('repair-shutters', () => ({
      output: [
        '[1/3] Hydraulikdruck pruefen ........ ok (212 bar)',
        '[2/3] Verriegelung loesen ........... ok',
        '[3/3] Segmente auffahren ............ 1 2 3 4 5 6',
        'shutterctl: all segments OPEN',
      ].join('\n'),
      code: 0,
    }));
  },
  feedback: [
    // wrong vault key: the fragment indicators flash, the door shudders
    { id: 's2-vault-denied', when: (c) => c.result.output.includes('vault-01: ACCESS DENIED'), pulse: 'S2_VAULT_DENIED' },
  ],
  steps: [
    {
      id: 's2-grep',
      needs: ['/var/log/security/auth.log'],
      title: 'Fragment A: im Log suchen',
      brief: 'Fragment A steht in /var/log/security/auth.log – zwischen hunderten Zeilen. Lies die Datei nicht von Hand: Lass das System nach dem Wort KEYFRAG_A suchen.',
      hints: [
        'Für die Suche IN Dateien gibt es ein Werkzeug, das nur die passenden Zeilen ausgibt.',
        'grep SUCHWORT DATEI – das Suchwort ist KEYFRAG_A.',
        'Tippe: grep KEYFRAG_A /var/log/security/auth.log',
      ],
      teaches: ['grep'],
      why: 'grep durchsucht Text nach Mustern und ist das wichtigste Werkzeug bei der Fehlersuche. Mit -i ignoriert es Groß- und Kleinschreibung, mit -n zeigt es Zeilennummern, mit -r durchsucht es ganze Verzeichnisbäume.',
      check: (c) => c.records.some((r) => r.stdout.includes(`KEYFRAG_A=${FRAG_A}`) && r.stdout.split('\n').length < 20),
      effects: [{ fx: 'S2_FRAGMENT_1', cam: 'vault', sound: 'unlock' }],
      react: (c) =>
        c.records.some((r) => r.name === 'cat' && r.stdout.split('\n').length > 100)
          ? 'Über dreihundert Zeilen – das liest niemand von Hand. Lass grep die Arbeit machen.'
          : null,
    },
    {
      id: 's2-find',
      needs: ['/usr/share/misc/.cache/beta.frag'],
      title: 'Fragment B: Datei aufspüren',
      brief: 'Fragment B ist kein Text in einem Log, sondern eine eigene Datei mit der Endung .frag – irgendwo im System. Spür sie auf.',
      hints: [
        'grep sucht in Dateien. Für die Suche NACH Dateien gibt es einen anderen Befehl.',
        'find STARTORDNER -name "MUSTER". Starte bei / und nimm als Muster "*.frag" – in Anführungszeichen.',
        'Tippe: find / -name "*.frag"',
      ],
      teaches: ['find'],
      why: 'find durchsucht Verzeichnisbäume nach Name, Typ, Größe oder Alter. Admins finden damit vergessene Konfigs, riesige Dateien oder alles, was sich in den letzten Minuten geändert hat.',
      // find, ls -R, tree -a, grep -r ...: whatever turns up the file (or already its content)
      check: (c) => printed(c, 'beta.frag') || printed(c, `KEYFRAG_B=${FRAG_B}`),
    },
    {
      id: 's2-fragb',
      needs: ['/usr/share/misc/.cache/beta.frag'],
      title: 'Fragment B auslesen',
      brief: 'Gefunden – tief versteckt in einem Cache-Ordner. Lies die Datei aus.',
      hints: [
        'Den Pfad hat dir find gerade ausgegeben.',
        'cat und dann der komplette Pfad. TAB hilft beim Tippen.',
        'Tippe: cat /usr/share/misc/.cache/beta.frag',
      ],
      teaches: [],
      why: 'Zwei Fragmente. Merke: find liefert Pfade, cat oder grep den Inhalt – in der Praxis kombiniert man beides ständig.',
      check: (c) => printed(c, `KEYFRAG_B=${FRAG_B}`),
      effects: [{ fx: 'S2_FRAGMENT_2', cam: 'vault', sound: 'unlock' }],
    },
    {
      id: 's2-pipe',
      title: 'Fragment C: Pipe bauen',
      brief: 'Fragment C wurde mehrfach rotiert. Unter /var/log gibt es viele Zeilen mit KEYFRAG_C – gültig ist nur die letzte. Suche rekursiv und lass dir nur die letzte Trefferzeile ausgeben, indem du zwei Befehle mit einer Pipe verbindest.',
      hints: [
        'grep -r durchsucht ein ganzes Verzeichnis. Das Zeichen | reicht die Ausgabe an den nächsten Befehl weiter.',
        'tail zeigt das Ende einer Ausgabe, mit -n 1 genau die letzte Zeile. Also: grep ... | tail ...',
        'Tippe: grep -r KEYFRAG_C /var/log | tail -n 1',
      ],
      teaches: ['|', 'tail'],
      why: 'Die Pipe ist die Superkraft der Shell: kleine Werkzeuge werden zu einer Kette verbunden. grep filtert, tail nimmt das Ende – so analysiert man in Sekunden Logs mit Millionen Zeilen.',
      check: (c) =>
        // the newest fragment alone on screen: a pipe is the short way, a temp file works as well
        c.result.output.includes(`KEYFRAG_C=${FRAG_C}`) && countInOutput(c, 'KEYFRAG_C=') === 1,
      effects: [{ fx: 'S2_FRAGMENT_3', cam: 'vault', sound: 'unlock' }],
      react: (c) =>
        (c.result.output.match(/KEYFRAG_C=/g) ?? []).length > 1
          ? 'Sechs Treffer – aber nur der neueste gilt. Häng mit einer Pipe einen zweiten Befehl an, der nur die letzte Zeile durchlässt.'
          : null,
    },
    {
      id: 's2-vault',
      title: 'Tresor öffnen',
      brief: 'Alle drei Fragmente sind da. Setz sie in der Reihenfolge A, B, C mit Bindestrichen zusammen und öffne den Tresor mit dem Programm vault.',
      hints: [
        'Wie das Programm bedient wird, steht in der README und in man vault.',
        'vault unlock und dann der Schlüssel in der Form AAA-BBB-CCC.',
        `Tippe: vault unlock ${KEY}`,
      ],
      teaches: [],
      why: 'Tresor offen. Du hast gerade drei Informationen aus drei Quellen zusammengetragen – genau so sieht Incident-Analyse aus: Logs durchsuchen, Dateien finden, Ergebnisse kombinieren.',
      check: () => vaultOpened,
      effects: [{ fx: 'S2_VAULT_OPEN', cam: 'vault', sound: 'vault' }],
    },
    {
      id: 's2-head',
      needs: [SCRIPT],
      title: 'Skript prüfen',
      brief: 'Der Tresor hat ein Skript nach /opt/vault gelegt. Führe nie blind fremde Skripte aus: Schau dir zuerst die ersten Zeilen an – nur den Kopf der Datei.',
      hints: [
        'tail zeigt das Ende einer Datei. Es gibt ein Gegenstück für den Anfang.',
        'head DATEI zeigt die ersten zehn Zeilen. Das Skript liegt in /opt/vault.',
        'Tippe: head /opt/vault/repair_shutters.sh',
      ],
      teaches: ['head'],
      why: 'head zeigt den Anfang einer Datei. Die erste Zeile eines Skripts, der Shebang, verrät, welcher Interpreter es ausführt. Ein kurzer Blick hinein, bevor man etwas startet, hat schon viele Server gerettet.',
      // head, cat, less, sed -n ...: the point is to read the script before running it
      check: (c) => printed(c, '#!/bin/bash'),
      radio: { from: 'alex', text: 'Erst hineinschauen, dann starten. Hätte das heute Nacht jemand mit dem Update gemacht, lägen wir alle im Bett.' },
    },
    {
      id: 's2-chmod',
      needs: [SCRIPT],
      title: 'Skript ausführbar machen',
      brief: 'Das Skript sieht sauber aus. Versuch es zu starten – und wenn das System sich weigert, schau dir mit ls -l die Rechte an und gib der Datei das fehlende Ausführungsrecht.',
      hints: [
        'In der Rechte-Spalte von ls -l steht rw-r--r--. Da fehlt das x für "execute". Rechte ändert man mit "change mode".',
        'chmod +x DATEI setzt das Ausführungsrecht.',
        'Tippe: chmod +x /opt/vault/repair_shutters.sh',
      ],
      teaches: ['chmod'],
      why: 'Unter Linux entscheidet nicht die Dateiendung, sondern das x-Recht, ob etwas ausführbar ist. chmod steuert Lesen, Schreiben und Ausführen für Besitzer, Gruppe und alle anderen – das Fundament der Systemsicherheit.',
      effects: [{ fx: 'S2_SCRIPT_ARMED', cam: 'shutters', sound: 'unlock' }],
      check: (c) => ((c.shell.fs.stat(SCRIPT)?.mode ?? 0) & 0o100) !== 0,
      react: (c) =>
        c.result.output.includes('Permission denied')
          ? 'Permission denied – typisch. Der Datei fehlt das Ausführungsrecht. ls -l zeigt dir die Rechte.'
          : null,
    },
    {
      id: 's2-run',
      needs: [SCRIPT],
      title: 'Schotts auffahren',
      brief: 'Jetzt ist es ausführbar. Starte das Skript – Programme im aktuellen Ordner ruft man mit Punkt und Schrägstrich davor auf.',
      hints: [
        'Die Shell sucht Programme nur in bestimmten Systemordnern. Für eine Datei an einem anderen Ort musst du den Pfad angeben.',
        'Mit dem vollen Pfad geht es von überall. Oder mit cd in den Ordner wechseln und ./ vor den Namen setzen.',
        'Tippe: /opt/vault/repair_shutters.sh',
      ],
      teaches: ['./skript'],
      why: 'Der Punkt steht für das aktuelle Verzeichnis. Linux führt aus Sicherheitsgründen nichts aus dem aktuellen Ordner aus, wenn du es nicht ausdrücklich mit Punkt-Schrägstrich verlangst – sonst könnte dir jemand ein falsches ls unterschieben.',
      check: (c) => c.programs.some((p) => p.id === 'repair-shutters' && p.code === 0),
      effects: [{ fx: 'S2_SHUTTERS_OPEN', cam: 'shutters', sound: 'door' }],
    },
  ],
  outro:
    'Die Schotts sind offen! Suchen, filtern, Rechte setzen – das ist echtes Admin-Handwerk. Jetzt zum Reaktorkern. Sei vorsichtig: Dort fliegt etwas herum, das nicht mir gehört.',
  radioIntro: {
    from: 'alex',
    text: 'Im Security Hub liegt Margits Freigabe für die Änderung RW-1042. Wenn du sie findest, lies sie. Zuerst aber die Schotts.',
  },
  radioOutro: {
    from: 'alex',
    text: 'Die Schotts sind auf. Hinter dem Reaktor liegt der Leitstand. Da sitzt Micha, und seine Tür hängt an derselben Steuerung. Hol ihn da raus.',
  },
  evidence: [
    {
      id: 'ev-freigabe',
      label: 'Freigabe RW-1042: nur 9.4.0, Sonntag',
      check: (c) => c.result.output.includes('FREIGABE RW-1042') && c.result.output.includes('Margit Ostwind'),
      radio: {
        from: 'alex',
        text: 'Margit hat 9.4.0 freigegeben, für Sonntagvormittag, mit Leuten vor Ort. Eingespielt wurde 9.4.1, nachts, über die Fernwartung. Das ist ein Beleg.',
      },
    },
  ],
};
