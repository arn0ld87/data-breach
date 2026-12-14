import type { ShellOptions } from '../shell/types.ts';
import { makeLog } from './loggen.ts';

export const SANDBOX_BANNER = `FacilityOS 9.4 · SANDBOX-TERMINAL
Freies Übungssystem ohne Missionen – hier kann nichts kaputtgehen.
Probier aus:  help · man ls · tree ~ · cat ~/aufgaben.txt · ps aux · sudo -l
Zurücksetzen: Button "Sandbox zurücksetzen" im Menü.
`;

const TASKS = `=== FREIE UEBUNGEN ===
 1. Wie viele Zeilen mit "Failed password" stehen in /var/log/auth.log?
      (grep ... | wc -l)
 2. Welcher Benutzer scheitert am haeufigsten?
      (grep, cut, sort, uniq -c)
 3. Lege ~/projekt/src und ~/projekt/docs in EINEM Befehl an. (mkdir -p)
 4. Mach ~/bin/hallo.sh ausfuehrbar und starte es.
 5. Packe ~/dokumente in ein Archiv ~/dokumente.tar.gz und liste es auf.
 6. Finde alle .conf-Dateien unter /etc. (find)
 7. Beende den Prozess "sleepy_worker" - erst hoeflich, dann notfalls hart.
 8. Schreibe drei Zeilen in ~/notiz.txt (echo ... >> ...) und zaehle sie.
 9. Welches Verzeichnis unter /var ist das groesste? (du -sh /var/*)
10. Entpacke /srv/archiv/altdaten.tar.gz nach /tmp.
`;

export function sandboxOptions(): ShellOptions {
  return {
    hostname: 'sandbox',
    user: 'operator',
    home: '/home/operator',
    disks: [
      { filesystem: '/dev/sda1', sizeKb: 41_943_040, usedKb: 14_680_064, mount: '/' },
      { filesystem: '/dev/sdb1', sizeKb: 20_971_520, usedKb: 6_291_456, mount: '/var' },
      { filesystem: 'tmpfs', sizeKb: 2_097_152, usedKb: 512, mount: '/tmp' },
    ],
    processes: [
      { pid: 1, user: 'root', command: '/sbin/init', protected: true },
      { pid: 201, user: 'root', command: '/usr/sbin/sshd -D' },
      { pid: 344, user: 'root', command: '/usr/sbin/cron -f' },
      { pid: 512, user: 'www-data', command: 'nginx: worker process', cpu: 1.2, mem: 0.9 },
      { pid: 2048, user: 'operator', command: '/home/operator/bin/sleepy_worker --forever', cpu: 12.5, mem: 2.1, ignoresTerm: true },
      { pid: 2222, user: 'operator', command: 'python3 backup_job.py', cpu: 3.3, mem: 4.0 },
    ],
    fs: {
      home: {
        type: 'dir',
        owner: 'root',
        children: {
          operator: {
            type: 'dir',
            children: {
              'aufgaben.txt': TASKS,
              bin: {
                type: 'dir',
                children: {
                  'hallo.sh': { content: '#!/bin/bash\n# kleines Beispielskript\necho "Hallo aus der Sandbox!"\necho "Du bist $USER"\nhostname\n', mode: 0o644 },
                },
              },
              dokumente: {
                type: 'dir',
                children: {
                  'bericht.txt': 'Quartalsbericht Facility 09\nStatus: stabil\nVorfaelle: 1 (Update 9.4.1)\n',
                  'namen.txt': 'timo\nmicha\nnadia\nmargit\nmicha\ntimo\nmicha\n',
                  'inventar.csv': 'id;artikel;anzahl\n1;netzteil;8\n2;datenkassette;40\n3;glasfaser;300\n',
                },
              },
              '.bashrc': '# ~/.bashrc\nexport EDITOR=nano\nalias ll="ls -la"\n',
            },
          },
        },
      },
      etc: {
        type: 'dir',
        owner: 'root',
        children: {
          hostname: 'sandbox\n',
          'os-release': 'NAME="FacilityOS"\nVERSION="9.4"\n',
          'ssh': { type: 'dir', owner: 'root', children: { 'sshd_config': 'Port 22\nPermitRootLogin no\nPasswordAuthentication no\n' } },
          nginx: { type: 'dir', owner: 'root', children: { 'nginx.conf': 'worker_processes auto;\nevents { worker_connections 1024; }\n', 'sites.conf': 'server { listen 80; root /srv/www; }\n' } },
          passwd: 'root:x:0:0:root:/root:/bin/bash\nwww-data:x:33:33::/var/www:/usr/sbin/nologin\noperator:x:1000:1000:Operator:/home/operator:/bin/bash\n',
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
              'auth.log': makeLog({
                seed: 77,
                lines: 240,
                host: 'sandbox',
                templates: [
                  'sshd[{n}]: Failed password for {user} from {ip} port {n} ssh2',
                  'sshd[{n}]: Failed password for {user} from {ip} port {n} ssh2',
                  'sshd[{n}]: Accepted publickey for {user} from {ip} port {n} ssh2',
                  'sudo: {user} : TTY=pts/0 ; COMMAND=/usr/bin/apt update',
                  'pam_unix(sshd:session): session opened for user {user}',
                ],
              }),
              'syslog': {
                content: makeLog({
                  seed: 78,
                  lines: 200,
                  host: 'sandbox',
                  templates: ['kernel: eth0: link up', 'cron[{n}]: (root) CMD (run-parts /etc/cron.hourly)', 'systemd[1]: Started Session {n}.', 'nginx[512]: GET /index.html 200', 'nginx[512]: GET /admin 403'],
                }),
                follow: [
                  'Mar 14 09:00:01 sandbox cron[4100]: (root) CMD (run-parts /etc/cron.hourly)',
                  'Mar 14 09:00:07 sandbox nginx[512]: GET /index.html 200',
                  'Mar 14 09:00:12 sandbox nginx[512]: GET /admin 403',
                  'Mar 14 09:00:20 sandbox sshd[4122]: Failed password for guest from 10.9.3.77 port 51515 ssh2',
                  'Mar 14 09:00:31 sandbox systemd[1]: Started Session 4123.',
                ],
              },
            },
          },
          cache: { type: 'dir', owner: 'root', children: { 'apt.bin': { content: 'bin\n', size: 734_003_200, owner: 'root' } } },
          www: { type: 'dir', owner: 'root', children: { 'index.html': { content: '<h1>Facility 09</h1>\n', owner: 'root' } } },
        },
      },
      srv: {
        type: 'dir',
        owner: 'root',
        children: {
          archiv: {
            type: 'dir',
            owner: 'root',
            children: {
              'altdaten.tar.gz': {
                owner: 'root',
                content: 'gzip compressed data\n',
                size: 48_211,
                archive: { altdaten: { type: 'dir', children: { '2087.txt': 'Jahresabschluss 2087\n', '2088.txt': 'Jahresabschluss 2088\n', 'geheim.txt': 'Hier steht nichts Geheimes. Gut entpackt!\n' } } },
              },
            },
          },
        },
      },
    },
  };
}
