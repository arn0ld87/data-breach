import type { Station } from './types.ts';
import type { DiskSpec, Shell } from '../shell/types.ts';
import { makeLog } from './loggen.ts';
import { usedWith } from './checks.ts';

const SUDO_PW = 'kernel09';
const CORE_DUMP = '/var/crash/rogue_daemon.core';
const RESTORED = '/opt/reactor/core/reactor.conf';
const GB = 1024 * 1024; // in KB

const README = `=== CORE REACTOR - LETZTE ANWEISUNG ===
Der Reaktor laeuft instabil. Reihenfolge einhalten:

 1. Live-Log beobachten:   /var/log/reactor.log   (Abbruch mit Strg+C)
 2. Zwei Prozesse laufen Amok. Beide beenden.
 3. /var ist voll - ohne freien Platz startet nichts. Platzfresser loeschen.
 4. Backup pruefen (MANIFEST muss 42 Zeilen haben) und
    /backup/core_backup.tar.gz nach /opt/reactor entpacken.
 5. sudo systemctl restart reactor

Dein sudo-Passwort als Notfall-Operator:  ${SUDO_PW}

PS: Wie das alles angefangen hat, steht in /var/log/change.log.

 -- Micha, Leitstand. Tuer klemmt, Kaffee ist alle.
`;

function disks(varUsedKb: number): DiskSpec[] {
  return [
    { filesystem: '/dev/sda1', sizeKb: 40 * GB, usedKb: 21 * GB, mount: '/' },
    { filesystem: '/dev/sdb1', sizeKb: 20 * GB, usedKb: varUsedKb, mount: '/var' },
    { filesystem: '/dev/sdc1', sizeKb: 200 * GB, usedKb: 88 * GB, mount: '/backup' },
    { filesystem: 'tmpfs', sizeKb: 4 * GB, usedKb: 12_288, mount: '/tmp' },
  ];
}

const manifest =
  Array.from({ length: 42 }, (_, i) => `core/segment_${String(i + 1).padStart(2, '0')}.dat  sha256:${(0x9e3779b1 * (i + 7) >>> 0).toString(16).padStart(8, '0')}`).join('\n') + '\n';

let reactorRestarted = false;

function alive(shell: Shell, name: string): boolean {
  return shell.processes.some((p) => p.name === name);
}

export const station3: Station = {
  sector: 3,
  name: 'Core Reactor',
  tagline: 'Sektor 3 · Prozesse & System',
  intro:
    'Der Reaktorkern. Siehst du die Drohne da oben? Die gehört zu einem Prozess, der Amok läuft. Und Rack sieben glüht. Lies die README – und beobachte zuerst das Live-Log des Reaktors.',
  shellOptions: () => {
    reactorRestarted = false;
    return {
      hostname: 'core-reactor',
      user: 'operator',
      home: '/home/operator',
      sudoPassword: SUDO_PW,
      disks: disks(20 * GB),
      processes: [
        { pid: 1, user: 'root', command: '/sbin/init', protected: true, cpu: 0.0, mem: 0.1 },
        { pid: 2, user: 'root', command: '[kthreadd]', protected: true },
        { pid: 211, user: 'root', command: '/usr/sbin/sshd -D', mem: 0.2 },
        { pid: 305, user: 'root', command: '/usr/bin/reactor_ctl --monitor --failsafe', protected: true, cpu: 2.1, mem: 1.4 },
        { pid: 388, user: 'root', command: '/usr/sbin/cron -f' },
        { pid: 412, user: 'coolant', command: '/usr/bin/coolant_pump --rpm 2400', cpu: 4.7, mem: 0.8 },
        { pid: 530, user: 'root', command: '/usr/bin/telemetryd --push', cpu: 0.6, mem: 0.5 },
        { pid: 6660, user: 'operator', command: '/usr/local/bin/rogue_daemon --swarm --no-limit', cpu: 97.3, mem: 12.4, ignoresTerm: true, stat: 'R' },
        { pid: 7421, user: 'root', command: '/tmp/.x/heat_miner -t 64 --rack 7', cpu: 188.0, mem: 31.9, stat: 'R' },
      ],
      fs: {
        home: {
          type: 'dir',
          owner: 'root',
          children: { operator: { type: 'dir', children: { 'README.txt': README } } },
        },
        var: {
          type: 'dir',
          owner: 'root',
          children: {
            log: {
              type: 'dir',
              owner: 'root',
              children: {
                'reactor.log': {
                  content: makeLog({
                    seed: 31,
                    lines: 120,
                    host: 'core-reactor',
                    templates: [
                      'reactor_ctl[305]: core temp {n} K, flux nominal',
                      'reactor_ctl[305]: WARN containment ring desync 0.{n} rad',
                      'coolant_pump[412]: flow {n} l/min',
                      'telemetryd[530]: push ok',
                    ],
                  }),
                  follow: [
                    'Mar 14 04:41:02 core-reactor reactor_ctl[305]: WARN core temp rising',
                    'Mar 14 04:41:03 core-reactor reactor_ctl[305]: ALERT drone control hijacked by rogue_daemon (pid 6660)',
                    'Mar 14 04:41:04 core-reactor reactor_ctl[305]: ALERT rack 7 at 96 C: heat_miner (pid 7421, user root)',
                    'Mar 14 04:41:05 core-reactor reactor_ctl[305]: ERROR /var: No space left on device',
                    'Mar 14 04:41:06 core-reactor reactor_ctl[305]: WARN containment ring desync 0.8812 rad',
                    'Mar 14 04:41:07 core-reactor reactor_ctl[305]: ALERT restart blocked until faults are cleared',
                  ],
                },
                'change.log':
                  'RW-1042  Mar 14 02:58  tkessler  fernwartung  updater --apply 9.4.1  (freigegeben war: 9.4.0)\n' +
                  'RW-1042  Mar 14 03:01  tkessler  fernwartung  cp heat_miner /tmp/.x/\n' +
                  'RW-1051  Mar 14 03:05  nbrem     intern       WARNUNG an Betrieb: 9.4.1 ist nicht freigegeben, bitte stoppen\n' +
                  'RW-1051  Mar 14 03:06  system    -            Warnung nicht zugestellt: Postfach Rufbereitschaft voll\n',
                'syslog': makeLog({
                  seed: 32,
                  lines: 90,
                  host: 'core-reactor',
                  templates: ['kernel: thermal zone {n}: critical', 'cron[{n}]: (root) CMD (logrotate)', 'kernel: Out of memory: score {n}'],
                }),
              },
            },
            crash: {
              type: 'dir',
              owner: 'root',
              children: {
                'rogue_daemon.core': { content: 'ELF core dump\n', owner: 'root', size: Math.round(11.9 * GB * 1024) },
                'telemetryd.core': { content: 'ELF core dump\n', owner: 'root', size: 18 * 1024 * 1024 },
                'README': { content: 'Core dumps abgestuerzter Prozesse. Duerfen nach Analyse geloescht werden.\n', owner: 'root' },
              },
            },
          },
        },
        backup: {
          type: 'dir',
          owner: 'root',
          children: {
            'MANIFEST.txt': { content: manifest, owner: 'root' },
            'core_backup.tar.gz': {
              owner: 'root',
              content: 'gzip compressed data\n',
              size: 4_812_332,
              archive: {
                core: {
                  type: 'dir',
                  children: {
                    'reactor.conf': 'MODE=stable\nRINGS=synchronized\nFLUX_LIMIT=0.82\nFAILSAFE=on\n',
                    'rods.map': 'A1 A2 A3 A4\nB1 B2 B3 B4\nC1 C2 C3 C4\n',
                    'firmware.bin': { content: 'FW 9.4.0 stable\n', size: 2_097_152 },
                  },
                },
              },
            },
            'old_backup_2087.tar.gz': { owner: 'root', content: 'gzip compressed data\n', size: 3_100_000, archive: { old: { type: 'dir', children: { 'reactor.conf': 'MODE=legacy\n' } } } },
          },
        },
        opt: {
          type: 'dir',
          owner: 'root',
          children: { reactor: { type: 'dir', owner: 'operator', children: { 'STATUS': 'core config: MISSING\n' } } },
        },
        tmp: { type: 'dir', mode: 0o1777, owner: 'root', children: { '.x': { type: 'dir', owner: 'root', children: { heat_miner: { content: 'ELF\n', mode: 0o755, owner: 'root' } } } } },
        etc: { type: 'dir', owner: 'root', children: { hostname: 'core-reactor\n', motd: 'Rechenwerk Ostwind GmbH - Facility 09 - Core Reactor\n' } },
      },
    };
  },
  setup: (shell, hooks) => {
    shell.registerCommand(
      'systemctl',
      ({ args, root }) => {
        const [sub, unitRaw] = args;
        const unit = (unitRaw ?? '').replace(/\.service$/, '');
        const stable = reactorRestarted || hooks.isStepDone('s3-restart');
        const faults: string[] = [];
        if (alive(shell, 'rogue_daemon')) faults.push('rogue_daemon still running (drone control hijacked)');
        if (alive(shell, 'heat_miner')) faults.push('heat_miner still running (rack 7 overheating)');
        if (shell.fs.exists(CORE_DUMP)) faults.push('/var: No space left on device');
        if (!shell.fs.isFile(RESTORED)) faults.push(`${RESTORED}: No such file or directory`);
        if (!sub) return { output: 'usage: systemctl status|restart|start|stop UNIT', code: 1 };
        if (sub === 'list-units' || (sub === 'status' && !unit)) {
          return { output: `UNIT             LOAD   ACTIVE SUB\nreactor.service  loaded ${stable ? 'active running' : 'failed failed'}\ncoolant.service  loaded active running\nsshd.service     loaded active running`, code: 0 };
        }
        if (unit !== 'reactor') return { output: `Unit ${unit || '?'}.service could not be found.`, code: 4 };
        if (sub === 'status') {
          return {
            output: stable
              ? '● reactor.service - Facility 09 Main Reactor\n     Loaded: loaded (/etc/systemd/system/reactor.service; enabled)\n     Active: active (running)\n     Status: "core stable, rings synchronized"'
              : `× reactor.service - Facility 09 Main Reactor\n     Loaded: loaded (/etc/systemd/system/reactor.service; enabled)\n     Active: failed (Result: exit-code)\n${faults.map((f) => `      fault: ${f}`).join('\n')}`,
            code: stable ? 0 : 3,
          };
        }
        if (sub === 'restart' || sub === 'start') {
          if (!root) return { output: `Failed to ${sub} reactor.service: Access denied\nSee system logs and 'systemctl status reactor.service' for details.`, code: 4 };
          if (faults.length) return { output: `Job for reactor.service failed because the control process exited with error code.\n${faults.map((f) => `  reactor_ctl: ${f}`).join('\n')}`, code: 1 };
          reactorRestarted = true;
          return { output: 'reactor.service: stopping ...\nreactor.service: loading /opt/reactor/core/reactor.conf\nreactor.service: containment rings synchronized\nreactor.service: core STABLE', code: 0 };
        }
        if (sub === 'stop') return { output: 'Failed to stop reactor.service: Operation refused, failsafe active.', code: 1 };
        return { output: `Unknown command verb '${sub}'.`, code: 1 };
      },
      {
        name: 'systemctl',
        summary: 'control the systemd system and service manager',
        synopsis: 'systemctl status|start|restart|stop UNIT',
        description: 'Query or change the state of services. Changing a service requires root privileges (sudo).',
        examples: ['systemctl status reactor', 'sudo systemctl restart reactor'],
      },
    );
  },
  feedback: [
    // SIGTERM is ignored: the drone gets angry instead of going down
    {
      id: 's3-drone-agitated',
      // the shell reports a kill only when a process dies, so: a kill aimed at it succeeded and it is still there
      when: (c) =>
        alive(c.shell, 'rogue_daemon') &&
        c.records.some((r) => ['kill', 'killall', 'pkill'].includes(r.name) && r.code === 0 && r.args.some((a) => a === '6660' || a.includes('rogue'))),
      pulse: 'S3_DRONE_AGITATED',
      sound: 'spark',
    },
    // kill on root's miner without the rights: the rack surges
    {
      id: 's3-rack-surge',
      when: (c) =>
        alive(c.shell, 'heat_miner') &&
        c.result.output.includes('Operation not permitted') &&
        c.records.some((r) => ['kill', 'killall', 'pkill'].includes(r.name) && r.code !== 0),
      pulse: 'S3_RACK_SURGE',
      sound: 'spark',
    },
    // restart refused or failed: the core flares up
    {
      id: 's3-reactor-surge',
      when: (c) => !reactorRestarted && c.records.some((r) => r.name === 'systemctl' && r.code !== 0 && ['restart', 'start'].includes(r.args[0] ?? '')),
      pulse: 'S3_REACTOR_SURGE',
      sound: 'spark',
    },
  ],
  steps: [
    {
      id: 's3-tailf',
      needs: ['/var/log/reactor.log'],
      title: 'Live-Log beobachten',
      brief: 'Bevor wir etwas anfassen: Schau dem Reaktor-Log live beim Schreiben zu. Die Datei heißt /var/log/reactor.log. Mit Strg+C beendest du die Beobachtung wieder.',
      hints: [
        'tail kennst du schon. Mit einer Option bleibt es an der Datei dran und zeigt neue Zeilen sofort.',
        'Die Option heißt -f wie "follow".',
        'Tippe: tail -f /var/log/reactor.log',
      ],
      teaches: ['tail -f'],
      why: 'tail -f ist der Live-Monitor jedes Admins: Man lässt das Log mitlaufen, löst im zweiten Terminal den Fehler aus und sieht sofort, was passiert. Das Log nennt dir gerade zwei Prozesse beim Namen.',
      check: (c) => c.records.some((r) => r.name === 'tail' && r.code === 0 && r.args.some((a) => /^-[a-z0-9]*f/i.test(a) || a.startsWith('--follow'))),
    },
    {
      id: 's3-ps',
      title: 'Prozesse auflisten',
      brief: 'Zwei Prozesse laufen Amok. Lass dir alle laufenden Prozesse des Systems anzeigen – von allen Benutzern – und finde ihre Prozess-IDs.',
      hints: [
        'Der Befehl für "process status" hat zwei Buchstaben. Ohne Optionen zeigt er aber nur deine eigenen Terminal-Prozesse.',
        'Mit den Optionen aux zeigt ps alle Prozesse aller Benutzer. Achte auf die Spalten PID und %CPU.',
        'Tippe: ps aux',
      ],
      teaches: ['ps'],
      why: 'ps aux ist der Blick in den Maschinenraum: Wer läuft, unter welchem Benutzer, mit wie viel CPU und Speicher. Die PID in der zweiten Spalte ist die Adresse, über die man einen Prozess anspricht.',
      effects: [{ fx: 'S3_DRONE_TAGGED', cam: 'drone', sound: 'unlock' }],
      check: (c) => usedWith(c, ['ps', 'top', 'pgrep'], (r) => r.stdout.includes('rogue_daemon') || /^6660\b/m.test(r.stdout)),
      react: (c) =>
        c.records.some((r) => r.name === 'ps' && r.code === 0 && !r.stdout.includes('rogue_daemon'))
          ? 'Das sind nur die Prozesse deines Terminals. Häng die Optionen a, u und x an, dann siehst du alle.'
          : null,
    },
    {
      id: 's3-kill',
      title: 'Rogue-Drohne abschießen',
      brief: 'Da ist er: rogue_daemon, fast hundert Prozent CPU. Er steuert die Drohne. Beende den Prozess über seine PID. Wenn er ein höfliches Signal ignoriert, werde deutlicher.',
      hints: [
        'kill PID schickt das Signal TERM – eine Bitte, sich zu beenden. Manche Prozesse ignorieren das.',
        'Signal 9, KILL, kann kein Prozess abfangen: kill -9 PID. Die PID steht in der zweiten Spalte von ps aux.',
        'Tippe: kill -9 6660',
      ],
      teaches: ['kill'],
      why: 'kill schickt Signale an Prozesse. Erst höflich mit TERM, damit das Programm sauber aufräumen kann – und nur wenn es nicht reagiert, mit -9. Das harte Signal lässt keine Zeit zum Speichern, also ist es immer das letzte Mittel.',
      check: (c) => !alive(c.shell, 'rogue_daemon'),
      effects: [{ fx: 'S3_DRONE_DOWN', cam: 'drone', sound: 'explosion' }],
      react: (c) =>
        c.records.some((r) => r.name === 'kill' && r.code === 0) && alive(c.shell, 'rogue_daemon')
          ? 'Keine Fehlermeldung – aber er läuft weiter. Der Prozess ignoriert das höfliche Signal. Zeit für Signal neun.'
          : null,
    },
    {
      id: 's3-sudo',
      solution: 'sudo kill -9 7421',
      title: 'Miner mit Root-Rechten beenden',
      brief: 'Die Drohne ist unten! Jetzt der zweite: heat_miner. Der gehört allerdings dem Benutzer root – ein normaler Benutzer darf ihn nicht beenden. Hol dir für diesen einen Befehl Root-Rechte.',
      hints: [
        'Ein vorangestelltes Wort führt einen einzelnen Befehl als Administrator aus: "superuser do".',
        'sudo vor den kill-Befehl setzen. Das Passwort steht in der README in deinem Home-Verzeichnis.',
        'Tippe: sudo kill -9 7421   und dann das Passwort kernel09',
      ],
      teaches: ['sudo'],
      why: 'sudo führt genau einen Befehl mit Root-Rechten aus und protokolliert das. Darum arbeitet man nie dauerhaft als root: Rechte nur dann, wenn man sie braucht – so bleibt ein Tippfehler ein Tippfehler und wird keine Katastrophe.',
      check: (c) => !alive(c.shell, 'heat_miner'),
      effects: [{ fx: 'S3_MINER_DOWN', cam: 'rack', sound: 'spark' }],
      radio: { from: 'alex', text: 'Der Miner lief als root und kam über die Fernwartung auf die Kiste. Wer so etwas in einem Punkt-Ordner ablegt, will nicht gefunden werden.' },
      react: (c) =>
        c.result.output.includes('Operation not permitted')
          ? 'Operation not permitted – der Prozess gehört root. Du brauchst höhere Rechte, aber nur für diesen einen Befehl.'
          : null,
    },
    {
      id: 's3-df',
      title: 'Speicherplatz prüfen',
      brief: 'Beide Störer sind weg. Aber das Log meldete "No space left on device". Prüfe, welches Dateisystem voll ist – in menschenlesbaren Einheiten.',
      hints: [
        '"disk free" zeigt die Belegung aller eingehängten Dateisysteme.',
        'df mit der Option -h rechnet in Gigabyte statt in Blöcken.',
        'Tippe: df -h',
      ],
      teaches: ['df'],
      why: 'Eine volle Platte ist einer der häufigsten Ausfallgründe überhaupt: Datenbanken stoppen, Logs brechen ab, Dienste starten nicht mehr. df -h ist deshalb bei fast jeder Störung einer der ersten Befehle.',
      check: (c) => c.records.some((r) => r.name === 'df' && r.code === 0),
    },
    {
      id: 's3-du',
      title: 'Platzfresser finden',
      brief: '/var ist zu hundert Prozent voll. df sagt dir, welche Platte voll ist – aber nicht, wer schuld ist. Finde heraus, welches Verzeichnis unter /var den Platz frisst.',
      hints: [
        '"disk usage" misst, wie viel Platz Verzeichnisse belegen.',
        'du -sh gibt pro Argument eine Summe aus. Mit /var/* bekommst du eine Zeile pro Unterordner.',
        'Tippe: du -sh /var/*',
      ],
      teaches: ['du'],
      why: 'df zeigt die Platte, du zeigt den Schuldigen. Mit du -sh und einem Sternchen arbeitet man sich Ebene für Ebene zum Platzfresser vor – meistens sind es Logs, Core-Dumps oder vergessene Backups.',
      check: (c) =>
        usedWith(c, ['du'], (r) => r.code === 0 && r.stdout.includes('crash')) ||
        // a long listing or a size search that names the core dump finds the same culprit
        usedWith(c, ['ls', 'dir', 'find'], (r) => r.stdout.includes('rogue_daemon.core') && (r.name === 'find' || r.args.some((a) => /^-[a-zA-Z]*l/.test(a)))),
    },
    {
      id: 's3-rm',
      title: 'Core-Dump löschen',
      brief: 'Zwölf Gigabyte in /var/crash: der Speicherabzug des abgestürzten rogue_daemon. Den braucht niemand mehr. Lösch die Datei – sie gehört root.',
      hints: [
        'Gelöscht wird mit "remove". Schau erst mit ls -lh /var/crash, wie die große Datei heißt.',
        'rm DATEI. Weil das Verzeichnis root gehört, brauchst du wieder sudo.',
        'Tippe: sudo rm /var/crash/rogue_daemon.core',
      ],
      teaches: ['rm'],
      why: 'rm löscht endgültig – es gibt keinen Papierkorb. Deshalb gilt: erst mit ls prüfen, was man trifft, dann löschen. Und rm -rf zusammen mit sudo tippt man nur, wenn man den Pfad dreimal gelesen hat.',
      effects: [{ fx: 'S3_DISK_FREED', cam: 'backup', sound: 'powerup' }],
      check: (c) => !c.shell.fs.exists(CORE_DUMP),
      onDone: (shell) => shell.setDisks(disks(8 * GB)),
    },
    {
      id: 's3-wc',
      needs: ['/backup/MANIFEST.txt'],
      title: 'Backup-Manifest zählen',
      brief: 'Platz ist wieder da. Bevor wir das Backup einspielen, prüfen wir es: Das Manifest unter /backup muss genau 42 Zeilen haben. Zähl nach – nicht von Hand.',
      hints: [
        '"word count" zählt Zeilen, Wörter und Zeichen.',
        'wc mit der Option -l zählt nur Zeilen.',
        'Tippe: wc -l /backup/MANIFEST.txt',
      ],
      teaches: ['wc'],
      why: 'wc -l zählt Zeilen – allein unscheinbar, am Ende einer Pipe unschlagbar: Wie viele Fehler stehen im Log? Wie viele Benutzer sind angemeldet? grep, Pipe, wc -l – und du hast die Zahl.',
      check: (c) =>
        usedWith(c, ['wc'], (r) => r.code === 0 && /\b42\b/.test(r.stdout)) ||
        // grep -c counts lines too
        usedWith(c, ['grep', 'egrep', 'fgrep'], (r) => /^(.*:)?42$/.test(r.stdout.trim())),
    },
    {
      id: 's3-tar',
      needs: ['/backup/core_backup.tar.gz'],
      title: 'Kern-Backup entpacken',
      brief: 'Zweiundvierzig – vollständig. Entpacke jetzt das Archiv /backup/core_backup.tar.gz nach /opt/reactor. In /backup selbst darfst du nicht schreiben.',
      hints: [
        'Archive mit der Endung tar.gz verarbeitet das Programm tar. Mit tar -tf kannst du vorher hineinschauen.',
        'tar -xzf ARCHIV entpackt: x für extract, z für gzip, f für file. Mit -C ZIELORDNER bestimmst du, wohin.',
        'Tippe: tar -xzf /backup/core_backup.tar.gz -C /opt/reactor',
      ],
      teaches: ['tar'],
      why: 'tar ist das Standardformat für Backups und Software-Pakete unter Linux. Die Buchstaben merkt man sich als Satz: x-z-f, extract zipped file. Und mit -t schaut man erst hinein, bevor man etwas überschreibt.',
      check: (c) => c.shell.fs.isFile(RESTORED),
      effects: [{ fx: 'S3_BACKUP_RESTORED', cam: 'reactor', sound: 'powerup' }],
      react: (c) =>
        c.records.some((r) => r.name === 'tar') && c.result.output.includes('Permission denied')
          ? 'In diesem Verzeichnis darfst du nicht schreiben. Gib tar mit -C ein Zielverzeichnis mit – oder wechsle vorher dorthin.'
          : null,
    },
    {
      id: 's3-restart',
      title: 'Reaktor neu starten',
      brief: 'Alles bereit: Störer beendet, Platz frei, Konfiguration zurück. Starte den Dienst reactor neu. Dienste verwaltet man mit systemctl – und einen Dienst neu starten darf nur root.',
      hints: [
        'systemctl status reactor zeigt dir den Zustand. Zum Neustarten gibt es das Unterkommando restart.',
        'Ohne Root-Rechte bekommst du "Access denied". Du weißt, welches Wort davor gehört.',
        'Tippe: sudo systemctl restart reactor',
      ],
      teaches: ['systemctl'],
      why: 'systemctl steuert auf modernen Linux-Systemen alle Dienste: starten, stoppen, neu starten, Status ansehen. "Hast du den Dienst schon neu gestartet?" ist nicht ohne Grund die berühmteste Frage der IT.',
      check: () => reactorRestarted,
      effects: [{ fx: 'S3_REACTOR_STABLE', cam: 'reactor', sound: 'powerup' }],
    },
  ],
  outro:
    'Reaktor stabil. Facility 09 läuft wieder – und zwar wegen dir. Du hast navigiert, gesucht, Rechte gesetzt, Prozesse beendet und einen Dienst wiederbelebt. Das ist kein Spiel mehr, das ist Systemadministration.',
  radioIntro: {
    from: 'alex',
    text: 'Micha hat sich gemeldet. Er sitzt im Leitstand fest und klingt, als hätte er geschlafen. Die README im Terminal ist von ihm. Halt dich an seine Reihenfolge.',
  },
  radioOutro: {
    from: 'alex',
    text: 'Reaktor stabil, die Tür zum Leitstand ist auf. Margit will um sechs einen Bericht. Schreib nur hinein, was belegt ist. Und weck Micha, seine Schicht ist gleich vorbei.',
  },
  evidence: [
    {
      id: 'ev-nadia',
      label: 'Change-Log: Nadias Warnung RW-1051',
      check: (c) => c.result.output.includes('nbrem') && c.result.output.includes('nicht freigegeben'),
      radio: {
        from: 'alex',
        text: 'Nadia hat um drei Uhr fünf gewarnt. Die Meldung ist nie angekommen, mein Postfach war voll. Das geht auf mich, nicht auf sie.',
      },
    },
  ],
};
