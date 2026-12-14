import type { ArgTest, Condition, CommandRule, OutputLine, Scenario } from '../scenario/schema';

/**
 * Station 3, "Core Reactor", as data (docs/SCENARIO_FORMAT.md). Pure data: no functions, so it
 * survives a JSON round trip.
 */

const SUDO_PW = 'kernel09';
const CORE_DUMP = '/var/crash/rogue_daemon.core';
const RESTORED = '/opt/reactor/core/reactor.conf';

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

const MANIFEST =
  Array.from({ length: 42 }, (_, i) => `core/segment_${String(i + 1).padStart(2, '0')}.dat  sha256:${((0x9e3779b1 * (i + 7)) >>> 0).toString(16).padStart(8, '0')}`).join('\n') + '\n';

/** The reactor runs: the restart set the flag, or the step is solved (a restored save lost the flag). */
const STABLE: Condition = { any: [{ flag: 'reactor-restarted' }, { stepDone: 's3-restart' }] };

// what keeps the reactor from starting
const ROGUE_UP: Condition = { process: 'rogue_daemon' };
const MINER_UP: Condition = { process: 'heat_miner' };
const DISK_FULL: Condition = { not: { missing: CORE_DUMP } };
const CONF_MISSING: Condition = { not: { file: RESTORED } };
const ANY_FAULT: Condition = { any: [ROGUE_UP, MINER_UP, DISK_FULL, CONF_MISSING] };

/** One line per fault that is present, each with the given prefix. */
function faultLines(prefix: string): OutputLine[] {
  return [
    { if: ROGUE_UP, then: `${prefix}rogue_daemon still running (drone control hijacked)` },
    { if: MINER_UP, then: `${prefix}heat_miner still running (rack 7 overheating)` },
    { if: DISK_FULL, then: `${prefix}/var: No space left on device` },
    { if: CONF_MISSING, then: `${prefix}${RESTORED}: No such file or directory` },
  ];
}

const UNITS: OutputLine[] = [
  'UNIT             LOAD   ACTIVE SUB',
  { if: STABLE, then: 'reactor.service  loaded active running', else: 'reactor.service  loaded failed failed' },
  'coolant.service  loaded active running',
  'sshd.service     loaded active running',
];

/** `systemctl X reactor` and `systemctl X reactor.service` name the same unit. */
const REACTOR: ArgTest = { arg: 1, is: ['reactor', 'reactor.service'] };
const CHANGE: ArgTest = { arg: 0, is: ['restart', 'start'] };

const SYSTEMCTL_RULES: CommandRule[] = [
  { args: [{ arg: 0, missing: true }], output: ['usage: systemctl status|restart|start|stop UNIT'], code: 1 },
  { args: [{ arg: 0, is: 'list-units' }], output: UNITS },
  // no unit given (or just ".service")
  { args: [{ arg: 0, is: 'status' }, { arg: 1, is: ['', '.service'] }], output: UNITS },
  {
    args: [{ arg: 0, is: 'status' }, REACTOR],
    when: STABLE,
    output: [
      '● reactor.service - Facility 09 Main Reactor',
      '     Loaded: loaded (/etc/systemd/system/reactor.service; enabled)',
      '     Active: active (running)',
      '     Status: "core stable, rings synchronized"',
    ],
  },
  {
    args: [{ arg: 0, is: 'status' }, REACTOR],
    output: [
      '× reactor.service - Facility 09 Main Reactor',
      '     Loaded: loaded (/etc/systemd/system/reactor.service; enabled)',
      '     Active: failed (Result: exit-code)',
      ...faultLines('      fault: '),
      // without faults the list is empty and the text ends in a line break
    ],
    code: 3,
  },
  {
    args: [CHANGE, REACTOR],
    root: false,
    output: ['Failed to {{arg0}} reactor.service: Access denied', "See system logs and 'systemctl status reactor.service' for details."],
    code: 4,
  },
  {
    args: [CHANGE, REACTOR],
    when: ANY_FAULT,
    output: ['Job for reactor.service failed because the control process exited with error code.', ...faultLines('  reactor_ctl: ')],
    code: 1,
  },
  {
    args: [CHANGE, REACTOR],
    output: ['reactor.service: stopping ...', 'reactor.service: loading /opt/reactor/core/reactor.conf', 'reactor.service: containment rings synchronized', 'reactor.service: core STABLE'],
    set: ['reactor-restarted'],
  },
  { args: [{ arg: 0, is: 'stop' }, REACTOR], output: ['Failed to stop reactor.service: Operation refused, failsafe active.'], code: 1 },
  { args: [REACTOR], output: ["Unknown command verb '{{arg0}}'."], code: 1 },
  // any other unit
  { args: [{ arg: 1, is: ['', '.service'] }], output: ['Unit ?.service could not be found.'], code: 4 },
  { output: ['Unit {{arg1|strip:.service}}.service could not be found.'], code: 4 },
];

export const coreReactor: Scenario = {
  format: 1,
  id: 'core-reactor',
  sector: 3,
  name:
    'Core Reactor',
  tagline:
    'Sektor 3 · Prozesse & System',
  intro:
    'Der Reaktorkern. Siehst du die Drohne da oben? Die gehört zu einem Prozess, der Amok läuft. Und Rack sieben glüht. Lies die README – und beobachte zuerst das Live-Log des Reaktors.',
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

  system: {
    hostname: 'core-reactor',
    user: 'operator',
    home: '/home/operator',
    sudoPassword: SUDO_PW,
    // /var is 20 GB full; solving s3-rm replaces the table (see setDisks)
    disks: [
      { filesystem: '/dev/sda1', sizeKb: 41_943_040, usedKb: 22_020_096, mount: '/' },
      { filesystem: '/dev/sdb1', sizeKb: 20_971_520, usedKb: 20_971_520, mount: '/var' },
      { filesystem: '/dev/sdc1', sizeKb: 209_715_200, usedKb: 92_274_688, mount: '/backup' },
      { filesystem: 'tmpfs', sizeKb: 4_194_304, usedKb: 12_288, mount: '/tmp' },
    ],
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
              // tail -f appends these lines one by one
              'reactor.log': {
                type: 'log',
                seed: 31,
                lines: 120,
                host: 'core-reactor',
                templates: [
                  'reactor_ctl[305]: core temp {n} K, flux nominal',
                  'reactor_ctl[305]: WARN containment ring desync 0.{n} rad',
                  'coolant_pump[412]: flow {n} l/min',
                  'telemetryd[530]: push ok',
                ],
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
              syslog: {
                type: 'log',
                seed: 32,
                lines: 90,
                host: 'core-reactor',
                templates: ['kernel: thermal zone {n}: critical', 'cron[{n}]: (root) CMD (logrotate)', 'kernel: Out of memory: score {n}'],
              },
            },
          },
          crash: {
            type: 'dir',
            owner: 'root',
            children: {
              // the displayed size (about 12 GB) is what fills /var; the content stays short
              'rogue_daemon.core': { content: 'ELF core dump\n', owner: 'root', size: 12_777_527_706 },
              'telemetryd.core': { content: 'ELF core dump\n', owner: 'root', size: 18_874_368 },
              README: { content: 'Core dumps abgestuerzter Prozesse. Duerfen nach Analyse geloescht werden.\n', owner: 'root' },
            },
          },
        },
      },
      backup: {
        type: 'dir',
        owner: 'root',
        children: {
          'MANIFEST.txt': { content: MANIFEST, owner: 'root' },
          // tar -x extracts the entries of `archive`; the content only shows what `file` would say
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
          'old_backup_2087.tar.gz': {
            owner: 'root',
            content: 'gzip compressed data\n',
            size: 3_100_000,
            archive: { old: { type: 'dir', children: { 'reactor.conf': 'MODE=legacy\n' } } },
          },
        },
      },
      opt: {
        type: 'dir',
        owner: 'root',
        children: { reactor: { type: 'dir', owner: 'operator', children: { STATUS: 'core config: MISSING\n' } } },
      },
      tmp: {
        type: 'dir',
        mode: 0o1777,
        owner: 'root',
        children: { '.x': { type: 'dir', owner: 'root', children: { heat_miner: { content: 'ELF\n', mode: 0o755, owner: 'root' } } } },
      },
      etc: { type: 'dir', owner: 'root', children: { hostname: 'core-reactor\n', motd: 'Rechenwerk Ostwind GmbH - Facility 09 - Core Reactor\n' } },
    },
  },

  commands: [
    {
      name: 'systemctl',
      man: {
        name: 'systemctl',
        summary: 'control the systemd system and service manager',
        synopsis: 'systemctl status|start|restart|stop UNIT',
        description: 'Query or change the state of services. Changing a service requires root privileges (sudo).',
        examples: ['systemctl status reactor', 'sudo systemctl restart reactor'],
      },
      usage: 'usage: systemctl status|restart|start|stop UNIT',
      rules: SYSTEMCTL_RULES,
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
      done: {
        any: [
          { record: { name: ['tail'], code: 0, arg: '^-[a-z0-9]*f', flags: 'i' } },
          { record: { name: ['tail'], code: 0, arg: '^--follow' } },
        ],
      },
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
      done: {
        record: { name: ['ps', 'top', 'pgrep'], stdout: { matches: 'rogue_daemon|^6660\\b' }, flags: 'm' },
      },
      effects: [{ fx: 'S3_DRONE_TAGGED', cam: 'drone', sound: 'unlock' }],
      mistakes: [
        {
          when: { record: { name: ['ps'], code: 0, stdout: { lacks: 'rogue_daemon' } } },
          say: 'Das sind nur die Prozesse deines Terminals. Häng die Optionen a, u und x an, dann siehst du alle.',
        },
      ],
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
      done: { process: 'rogue_daemon', alive: false },
      effects: [{ fx: 'S3_DRONE_DOWN', cam: 'drone', sound: 'explosion' }],
      mistakes: [
        {
          when: { all: [{ ran: ['kill'], code: 0 }, { process: 'rogue_daemon' }] },
          say: 'Keine Fehlermeldung – aber er läuft weiter. Der Prozess ignoriert das höfliche Signal. Zeit für Signal neun.',
        },
      ],
    },
    {
      id: 's3-sudo',
      title: 'Miner mit Root-Rechten beenden',
      brief: 'Die Drohne ist unten! Jetzt der zweite: heat_miner. Der gehört allerdings dem Benutzer root – ein normaler Benutzer darf ihn nicht beenden. Hol dir für diesen einen Befehl Root-Rechte.',
      hints: [
        'Ein vorangestelltes Wort führt einen einzelnen Befehl als Administrator aus: "superuser do".',
        'sudo vor den kill-Befehl setzen. Das Passwort steht in der README in deinem Home-Verzeichnis.',
        'Tippe: sudo kill -9 7421   und dann das Passwort kernel09',
      ],
      teaches: ['sudo'],
      why: 'sudo führt genau einen Befehl mit Root-Rechten aus und protokolliert das. Darum arbeitet man nie dauerhaft als root: Rechte nur dann, wenn man sie braucht – so bleibt ein Tippfehler ein Tippfehler und wird keine Katastrophe.',
      solution: 'sudo kill -9 7421',
      done: { process: 'heat_miner', alive: false },
      effects: [{ fx: 'S3_MINER_DOWN', cam: 'rack', sound: 'spark' }],
      mistakes: [
        {
          when: { output: 'Operation not permitted' },
          say: 'Operation not permitted – der Prozess gehört root. Du brauchst höhere Rechte, aber nur für diesen einen Befehl.',
        },
      ],
      radio: {
        from: 'alex',
        text: 'Der Miner lief als root und kam über die Fernwartung auf die Kiste. Wer so etwas in einem Punkt-Ordner ablegt, will nicht gefunden werden.',
      },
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
      done: { ran: ['df'], code: 0 },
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
      done: {
        any: [
          { record: { name: ['du'], code: 0, stdout: { contains: 'crash' } } },
          { record: { name: ['find'], stdout: { contains: 'rogue_daemon.core' } } },
          { record: { name: ['ls', 'dir'], arg: '^-[a-zA-Z]*l', stdout: { contains: 'rogue_daemon.core' } } },
        ],
      },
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
      done: { missing: '/var/crash/rogue_daemon.core' },
      effects: [{ fx: 'S3_DISK_FREED', cam: 'backup', sound: 'powerup' }],
      setDisks: [
        { filesystem: '/dev/sda1', sizeKb: 41943040, usedKb: 22020096, mount: '/' },
        { filesystem: '/dev/sdb1', sizeKb: 20971520, usedKb: 8388608, mount: '/var' },
        { filesystem: '/dev/sdc1', sizeKb: 209715200, usedKb: 92274688, mount: '/backup' },
        { filesystem: 'tmpfs', sizeKb: 4194304, usedKb: 12288, mount: '/tmp' },
      ],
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
      done: {
        any: [
          { record: { name: ['wc'], code: 0, stdout: { matches: '\\b42\\b' } } },
          { record: { name: ['grep', 'egrep', 'fgrep'], stdout: { matches: '^(.*:)?42$', trim: true } } },
        ],
      },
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
      done: { file: '/opt/reactor/core/reactor.conf' },
      effects: [{ fx: 'S3_BACKUP_RESTORED', cam: 'reactor', sound: 'powerup' }],
      mistakes: [
        {
          when: { all: [{ ran: ['tar'] }, { output: 'Permission denied' }] },
          say: 'In diesem Verzeichnis darfst du nicht schreiben. Gib tar mit -C ein Zielverzeichnis mit – oder wechsle vorher dorthin.',
        },
      ],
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
      done: { flag: 'reactor-restarted' },
      effects: [{ fx: 'S3_REACTOR_STABLE', cam: 'reactor', sound: 'powerup' }],
    },
  ],

  feedback: [
    {
      id: 's3-drone-agitated',
      when: {
        all: [{ process: 'rogue_daemon' }, { ran: ['kill', 'killall', 'pkill'], code: 0, arg: '^6660$|rogue' }],
      },
      pulse: 'S3_DRONE_AGITATED',
      sound: 'spark',
    },
    {
      id: 's3-rack-surge',
      when: {
        all: [
          { process: 'heat_miner' },
          { output: 'Operation not permitted' },
          { record: { name: ['kill', 'killall', 'pkill'], notCode: 0 } },
        ],
      },
      pulse: 'S3_RACK_SURGE',
      sound: 'spark',
    },
    {
      id: 's3-reactor-surge',
      when: {
        all: [
          { not: { flag: 'reactor-restarted' } },
          { record: { name: ['systemctl'], notCode: 0, args: [{ arg: 0, is: ['restart', 'start'] }] } },
        ],
      },
      pulse: 'S3_REACTOR_SURGE',
      sound: 'spark',
    },
  ],

  evidence: [
    {
      id: 'ev-nadia',
      label: 'Change-Log: Nadias Warnung RW-1051',
      found: { all: [{ output: 'nbrem' }, { output: 'nicht freigegeben' }] },
      radio: {
        from: 'alex',
        text: 'Nadia hat um drei Uhr fünf gewarnt. Die Meldung ist nie angekommen, mein Postfach war voll. Das geht auf mich, nicht auf sie.',
      },
    },
  ],
};
