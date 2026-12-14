import type { Condition, OutputLine, Scenario } from '../scenario/schema';

/**
 * Station 1, "Storage Bay", as data. Reference example for the scenario format
 * (docs/SCENARIO_FORMAT.md). Pure data: no functions, so it survives a JSON round trip.
 */

const CODE = '7391';
const CONF = '/srv/airlock/config/airlock.conf';

const README = `=== NOTFALLPROTOKOLL STORAGE BAY ===
Update 9.4.1 ist fehlgeschlagen. Die Schleusensteuerung hat ihre
Konfiguration verloren, die Strombruecke ist ohne Saft.

 1. Der Zugangscode liegt im Lager unter /srv/storage (Wartungsbereich).
    Achtung: Die Wartung versteckt ihre Dateien gern.
 2. Die Schleusen-Konfig gehoert nach ${CONF}
    Ein Backup liegt unter /opt/backup.
 3. Danach: airlock open <code>

PS: Wer das Update gestartet hat, steht in /var/log/update.log.
    Ich habe es nicht bestellt.

 -- Micha, Nachtschicht
`;

const CONF_BAK = `# Facility 09 - Airlock Controller (airlock-02)
# Backup vom letzten stabilen Stand
DOOR_ID=airlock-02
BRIDGE_POWER=enabled
MODE=manual
TIMEOUT=30
`;

/** The config file exists and switches the power bridge on. */
const HAS_CONF: Condition = { file: CONF, contains: 'BRIDGE_POWER=enabled' };

const STATUS: OutputLine[] = [
  'airlock-02',
  { if: HAS_CONF, then: `  config : ${CONF}`, else: '  config : MISSING' },
  { if: HAS_CONF, then: '  power  : bridge online', else: '  power  : bridge offline' },
  // after a restored save the flag is gone, but the solved step still says the door is open
  { if: { any: [{ flag: 'airlock-open' }, { stepDone: 's1-open' }] }, then: '  door   : OPEN', else: '  door   : LOCKED' },
];

export const storageBay: Scenario = {
  format: 1,
  id: 'storage-bay',
  sector: 1,
  name: 'Storage Bay',
  tagline: 'Sektor 1 · Grundlagen',
  intro:
    'Willkommen in Facility 09. Ich bin Alex, Leiter IT-Betrieb, und heute Nacht an deiner Seite. Das Update hat die Anlage zerlegt – wir reparieren sie über die Konsole. Geh zum Terminal und drück E, oder öffne mit TAB jederzeit dein Cyber-Deck.',
  outro:
    'Schleuse offen! Du kannst dich jetzt orientieren, Dateien lesen, kopieren und umbenennen. Geh durch die Schleuse in den Security Hub – dort wird gesucht.',
  radioIntro: {
    from: 'alex',
    text: 'Micha hat Nachtschicht, geht aber nicht ans Funkgerät. Mein Zugang ist seit dem Update gesperrt, also tippst du und ich bleibe neben dir. Fang am Terminal an, er hat dir etwas hinterlegt.',
  },
  radioOutro: {
    from: 'alex',
    text: 'Die Schleuse ist offen, ich sehe es auf dem Plan. Eine Sache noch: Das Update lief unter der Änderungskennung RW-1042. Bei mir hat die niemand angemeldet. Halt die Augen offen.',
  },

  system: {
    hostname: 'storage-bay',
    user: 'operator',
    home: '/home/operator',
    env: { FACILITY: '09' },
    disks: [
      { filesystem: '/dev/sda1', sizeKb: 41_943_040, usedKb: 17_301_504, mount: '/' },
      { filesystem: '/dev/sdb1', sizeKb: 104_857_600, usedKb: 61_865_984, mount: '/srv' },
      { filesystem: 'tmpfs', sizeKb: 2_097_152, usedKb: 1_024, mount: '/tmp' },
    ],
    processes: [
      { pid: 1, user: 'root', command: '/sbin/init', protected: true },
      { pid: 214, user: 'root', command: '/usr/sbin/sshd -D' },
      { pid: 377, user: 'root', command: '/usr/bin/airlockd --door airlock-02', cpu: 0.3 },
      { pid: 402, user: 'root', command: '/usr/sbin/cron -f' },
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
              notes: {
                type: 'dir',
                children: {
                  'todo.txt': '- Kaffeemaschine entkalken\n- Regal C neu beschriften\n- Alex fragen, warum das Update nachts laeuft\n',
                  'schicht.txt':
                    'Nachtschicht, Micha.\n02:55 - Timo meldet sich ueber die Fernwartung an. Sagt: nur Pakete.\n03:00 - Update 9.4.1 gestartet. Wer hat das bestellt?\n03:12 - Alle Tueren verriegelt. Niemand weiss den Code auswendig.\n03:20 - Gehe in den Leitstand. Der Azubi soll hier anfangen.\n',
                },
              },
            },
          },
        },
      },
      srv: {
        type: 'dir',
        owner: 'operator',
        children: {
          storage: {
            type: 'dir',
            children: {
              crates: {
                type: 'dir',
                children: {
                  'crate_A17.txt': 'Inhalt: 40x Datenkassette LTO-12\nZustand: ok\n',
                  'crate_B02.txt': 'Inhalt: Kuehlmittel-Kartuschen\nZustand: 2 undicht\n',
                  'crate_C09.txt': 'Inhalt: Ersatz-Netzteile 1600W\nZustand: ok\n',
                },
              },
              manifests: {
                type: 'dir',
                children: {
                  'inventory.csv': 'id,regal,inhalt,anzahl\nA17,A,datenkassette,40\nB02,B,kuehlmittel,12\nC09,C,netzteil,8\nD01,D,glasfaser,300\n',
                },
              },
              maintenance: {
                type: 'dir',
                children: {
                  'checklist.txt': 'Wartung KW11\n[x] Filter getauscht\n[x] Regal A geprueft\n[ ] Schleuse 02 Code rotieren\n',
                  '.access_code': `AIRLOCK-02 ACCESS CODE: ${CODE}\n(nicht weitersagen)\n`,
                },
              },
            },
          },
          airlock: { type: 'dir', children: {} },
        },
      },
      opt: {
        type: 'dir',
        owner: 'root',
        children: {
          backup: {
            type: 'dir',
            owner: 'root',
            children: {
              'airlock.conf.bak': CONF_BAK,
              'lights.conf.bak': 'MODE=emergency\nCOLOR=red\n',
              README: 'Backups vom letzten stabilen Stand. Nur kopieren, nichts verschieben!\nErst sichern, dann reparieren. -- Micha\n',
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
              'update.log': {
                type: 'log',
                seed: 11,
                lines: 60,
                host: 'storage-bay',
                templates: [
                  'updater[{n}]: unpacking package core-{n}.pkg',
                  'updater[{n}]: verifying signature ... ok',
                  'updater[{n}]: WARN checksum mismatch in block {n}',
                  'kernel: usb 2-1: device descriptor read error',
                  'airlockd[377]: heartbeat ok',
                ],
                inject: {
                  20: 'updater[4411]: change RW-1042 requested by tkessler via fernwartung, target 9.4.1',
                  57: 'updater[4411]: ERROR update 9.4.1 failed, rolling back',
                  58: 'airlockd[377]: ERROR config /srv/airlock/config/airlock.conf missing',
                  59: 'airlockd[377]: door airlock-02 LOCKED, bridge power OFF',
                },
              },
            },
          },
        },
      },
      etc: {
        type: 'dir',
        owner: 'root',
        children: {
          hostname: 'storage-bay\n',
          'os-release': 'NAME="FacilityOS"\nVERSION="9.4.0 (Rollback)"\nID=facilityos\n',
          motd: 'Rechenwerk Ostwind GmbH - Facility 09 - Storage Bay - Notfallkonsole\n',
        },
      },
    },
  },

  commands: [
    {
      name: 'airlock',
      man: {
        name: 'airlock',
        summary: 'control utility for facility airlocks',
        synopsis: 'airlock status | airlock open CODE',
        description: `Shows the state of airlock-02 or opens it. Opening requires a valid config file at ${CONF} and the 4-digit access code.`,
        examples: ['airlock status', 'airlock open 1234'],
      },
      usage: 'usage: airlock status | airlock open <code>',
      // rules are tried top to bottom, the first match answers
      rules: [
        { args: [{ arg: 0, missing: true }], output: STATUS },
        { args: [{ arg: 0, is: 'status' }], output: STATUS },
        {
          args: [{ arg: 0, is: 'open' }],
          when: { not: HAS_CONF },
          output: [`airlock: cannot read ${CONF}: No such file or directory`, 'airlock: bridge power offline'],
          code: 2,
        },
        { args: [{ arg: 0, is: 'open' }, { arg: 1, missing: true }], output: ['airlock: missing access code', 'usage: airlock open <code>'], code: 2 },
        {
          args: [
            { arg: 0, is: 'open' },
            { arg: 1, digits: CODE },
          ],
          output: ['airlock-02: code accepted', 'airlock-02: hydraulics engaged', 'airlock-02: door OPEN'],
          set: ['airlock-open'],
        },
        { args: [{ arg: 0, is: 'open' }], output: ['airlock-02: ACCESS DENIED (wrong code)'], code: 1 },
        // every other first argument
        { output: ["airlock: unknown subcommand '{{arg0}}'", 'usage: airlock status | airlock open <code>'], code: 2 },
      ],
    },
  ],

  steps: [
    {
      id: 's1-pwd',
      title: 'Wo bin ich?',
      brief: 'Erster Schritt auf jedem fremden System: Finde heraus, in welchem Verzeichnis du gerade stehst.',
      hints: [
        'Es gibt einen Befehl, der dein aktuelles Arbeitsverzeichnis ausgibt – "print working directory".',
        'Die Abkürzung besteht aus drei Buchstaben: p, w, d.',
        'Tippe: pwd',
      ],
      teaches: ['pwd'],
      why: 'Mit pwd weißt du immer, wo du stehst. Auf echten Servern prüft man das, bevor man etwas löscht oder verschiebt – ein Befehl im falschen Verzeichnis kann teuer werden.',
      done: { fact: 'showed-working-dir' },
    },
    {
      id: 's1-ls',
      title: 'Umsehen',
      brief: 'Gut. Jetzt schau nach, welche Dateien und Ordner hier liegen.',
      hints: ['Der Befehl heißt "list" – abgekürzt auf zwei Buchstaben.', 'l und s.', 'Tippe: ls'],
      teaches: ['ls'],
      why: 'ls ist der meistgetippte Befehl überhaupt. Er zeigt den Inhalt eines Verzeichnisses – mit ls -l bekommst du zusätzlich Rechte, Besitzer und Größe.',
      done: { fact: 'listed-files' },
    },
    {
      id: 's1-cat',
      needs: ['/home/operator/README.txt'],
      title: 'Notfallprotokoll lesen',
      brief: 'Da liegt eine README-Datei. Lass dir ihren Inhalt ausgeben – darin steht, was die Schichtleitung hinterlassen hat.',
      hints: [
        'Es gibt einen Befehl, der Dateiinhalte direkt ins Terminal schreibt. Er heißt wie ein Haustier.',
        'cat gefolgt vom Dateinamen. Mit der TAB-Taste vervollständigt das Terminal den Namen.',
        'Tippe: cat README.txt',
      ],
      teaches: ['cat'],
      why: 'cat gibt Dateien aus – ideal für Konfigurationen und kurze Logs. Für lange Dateien nimmt man später lieber head, tail oder less.',
      done: { printed: 'NOTFALLPROTOKOLL' },
    },
    {
      id: 's1-cd',
      title: 'Ins Lager wechseln',
      brief: 'Der Zugangscode liegt irgendwo unter /srv/storage. Wechsle in dieses Verzeichnis.',
      hints: [
        'Mit "change directory" bewegst du dich durchs Dateisystem.',
        'cd nimmt einen Pfad. Pfade mit / am Anfang sind absolut und gelten von überall.',
        'Tippe: cd /srv/storage',
      ],
      teaches: ['cd'],
      why: 'cd ist deine Fortbewegung. Absolute Pfade beginnen mit /, relative gehen vom aktuellen Ort aus; cd .. geht eine Ebene hoch, cd allein bringt dich nach Hause.',
      done: { cwd: '/srv/storage', orBelow: true },
    },
    {
      id: 's1-hidden',
      needs: ['/srv/storage/maintenance/.access_code'],
      title: 'Versteckte Dateien finden',
      brief: 'Sieh dich im Lager um. Der Wartungsordner wirkt harmlos – aber die Wartung versteckt ihre Dateien. Versteckte Dateien beginnen unter Linux mit einem Punkt.',
      hints: [
        'Ein normales ls zeigt Dateien mit Punkt am Anfang nicht. Dafür braucht ls eine Option.',
        'Die Option heißt -a wie "all". Du kannst sie mit -l kombinieren: ls -la. Schau in den Ordner maintenance.',
        'Tippe: ls -la maintenance',
      ],
      teaches: ['ls -a'],
      why: 'Dateien mit führendem Punkt sind versteckt – so liegen in jedem Home-Verzeichnis Konfigurationen wie .bashrc oder .ssh. Mit ls -la siehst du wirklich alles.',
      // any listing that shows the hidden file counts; reading the code proves it was found too
      done: { any: [{ printed: '.access_code' }, { printed: CODE }] },
    },
    {
      id: 's1-code',
      needs: ['/srv/storage/maintenance/.access_code'],
      title: 'Zugangscode auslesen',
      brief: 'Da ist sie: eine versteckte Datei mit dem Code. Lies sie aus und merk dir die vier Ziffern.',
      hints: [
        'Du kennst den Befehl zum Ausgeben von Dateien schon.',
        'cat funktioniert auch mit versteckten Dateien – den Punkt einfach mittippen.',
        'Tippe: cat maintenance/.access_code',
      ],
      teaches: [],
      why: 'Code gefunden – das Tastenfeld an der Schleuse hat ihn registriert. Übrigens: Zugangsdaten im Klartext in Dateien abzulegen ist ein klassischer Sicherheitsfehler, den Admins bei Audits genau so aufspüren.',
      done: { printed: CODE },
      effects: [{ fx: 'S1_CODE_ACCEPTED', cam: 'airlock', sound: 'unlock' }],
    },
    {
      id: 's1-mkdir',
      title: 'Konfig-Verzeichnis anlegen',
      brief: 'Die Schleuse hat Strom nötig, und die Steuerung sucht ihre Konfiguration unter /srv/airlock/config. Dieses Verzeichnis fehlt. Lege es an.',
      hints: [
        'Verzeichnisse erstellt man mit "make directory".',
        'mkdir gefolgt vom Pfad des neuen Ordners.',
        'Tippe: mkdir /srv/airlock/config',
      ],
      teaches: ['mkdir'],
      why: 'mkdir legt Verzeichnisse an. Mit mkdir -p erzeugst du gleich ganze Pfade inklusive fehlender Zwischenordner – Standard in jedem Installationsskript.',
      done: { dir: '/srv/airlock/config' },
    },
    {
      id: 's1-cp',
      needs: ['/opt/backup/airlock.conf.bak'],
      title: 'Backup kopieren',
      brief: 'Unter /opt/backup liegt eine Sicherung der Schleusen-Konfiguration. Kopiere sie in das neue Verzeichnis – kopieren, nicht verschieben, das Backup soll bleiben.',
      hints: [
        'Schau erst mit ls /opt/backup, wie die Datei heißt. Kopiert wird mit "copy".',
        'cp QUELLE ZIEL – die Quelle ist /opt/backup/airlock.conf.bak, das Ziel dein neuer Ordner.',
        'Tippe: cp /opt/backup/airlock.conf.bak /srv/airlock/config/',
      ],
      teaches: ['cp'],
      why: 'cp kopiert Dateien, mit -r auch ganze Verzeichnisse. Profis kopieren eine Konfig immer erst zur Seite, bevor sie etwas ändern – das ist das billigste Backup der Welt.',
      done: { any: [{ file: '/srv/airlock/config/airlock.conf.bak' }, { file: CONF }] },
      mistakes: [
        {
          when: { all: [{ output: 'Permission denied' }, { raw: 'mv' }] },
          say: 'Das Backup gehört root – verschieben darfst du es nicht. Kopieren reicht völlig.',
        },
      ],
      radio: { from: 'alex', text: 'Kopiert, nicht verschoben. Gut. Micha sagt das jedem Azubi: erst sichern, dann reparieren.' },
    },
    {
      id: 's1-mv',
      title: 'Datei umbenennen',
      brief: 'Fast. Die Steuerung erwartet exakt den Namen airlock.conf – ohne die Endung .bak. Benenne die Kopie um.',
      hints: [
        'Unter Linux gibt es keinen eigenen Umbenennen-Befehl. Man "verschiebt" die Datei auf einen neuen Namen.',
        'mv ALT NEU. Wechsle am besten erst mit cd in /srv/airlock/config.',
        'Tippe: mv /srv/airlock/config/airlock.conf.bak /srv/airlock/config/airlock.conf',
      ],
      teaches: ['mv'],
      why: 'mv verschiebt und benennt um – beides ist für Linux dasselbe. Die Strombrücke fährt hoch, weil der Dienst seine Konfig jetzt unter dem erwarteten Namen findet. Genau so banal sind viele echte Ausfälle.',
      done: HAS_CONF,
      effects: [{ fx: 'S1_POWER_ON', cam: 'bridge', sound: 'powerup' }],
    },
    {
      id: 's1-open',
      title: 'Schleuse öffnen',
      brief: 'Strom ist da, Konfig ist da, den Code kennst du. Öffne die Schleuse mit dem Steuerprogramm airlock. Wie man es bedient, verrät dir man airlock.',
      hints: [
        'Fast jedes Programm erklärt sich selbst: man PROGRAMM zeigt die Anleitung.',
        'Das Programm will das Unterkommando open und den vierstelligen Code.',
        `Tippe: airlock open ${CODE}`,
      ],
      teaches: ['man'],
      why: 'Niemand kennt alle Optionen auswendig. man und --help sind die eingebaute Dokumentation – echte Admins schlagen ständig nach, das ist kein Zeichen von Schwäche.',
      done: { flag: 'airlock-open' },
      effects: [{ fx: 'S1_AIRLOCK_OPEN', cam: 'airlock', sound: 'door' }],
    },
  ],

  // wrong access code: the keypad at the airlock answers
  feedback: [{ id: 's1-code-denied', when: { output: 'ACCESS DENIED (wrong code)' }, pulse: 'S1_KEYPAD_DENIED' }],

  evidence: [
    {
      id: 'ev-timo',
      label: 'Update-Log: RW-1042, Konto tkessler',
      found: { all: [{ output: 'RW-1042' }, { output: 'tkessler' }] },
      radio: {
        from: 'alex',
        text: 'Tkessler, das ist Timo Kessler aus der Fernwartung. Mir hat er gesagt, er fasst heute Nacht nur Pakete an. Merk dir die Zeile.',
      },
    },
  ],
};
