import type { CheatEntry } from './types.ts';

/**
 * `key` matches Step.teaches. Entries with `after` unlock as a bonus once that step is done;
 * entries with `always` are available from the start.
 */
export interface CheatDef extends CheatEntry {
  key: string;
  after?: string;
  always?: boolean;
}

export const CHEATSHEET: CheatDef[] = [
  { key: 'help', always: true, cmd: 'help', category: 'System', desc: 'Übersicht aller Befehle dieser Konsole.', examples: ['help'] },
  { key: 'hint', always: true, cmd: 'hint', category: 'System', desc: 'Alex um einen Tipp bitten (drei Stufen). mission zeigt das aktuelle Ziel.', examples: ['hint', 'mission'] },
  { key: 'clear', always: true, cmd: 'clear', category: 'System', desc: 'Bildschirm leeren (auch Strg+L). history zeigt bisherige Befehle.', examples: ['clear', 'history'] },

  { key: 'pwd', cmd: 'pwd', category: 'Navigation', desc: 'Aktuelles Verzeichnis ausgeben (print working directory).', examples: ['pwd'] },
  { key: 'ls', cmd: 'ls', category: 'Navigation', desc: 'Inhalt eines Verzeichnisses auflisten. -l zeigt Rechte, Besitzer, Größe.', examples: ['ls', 'ls -l /var/log'] },
  { key: 'ls -a', cmd: 'ls -a', category: 'Navigation', desc: 'Auch versteckte Dateien (mit Punkt am Anfang) anzeigen.', examples: ['ls -la', 'ls -a ~'] },
  { key: 'cd', cmd: 'cd', category: 'Navigation', desc: 'Verzeichnis wechseln. .. = eine Ebene hoch, ~ = Home, - = zurück.', examples: ['cd /srv/storage', 'cd ..', 'cd'] },
  { key: 'tree', after: 's1-open', cmd: 'tree', category: 'Navigation', desc: 'Bonus: Verzeichnisbaum grafisch anzeigen.', examples: ['tree', 'tree -L 2 /srv'] },

  { key: 'cat', cmd: 'cat', category: 'Dateien', desc: 'Dateiinhalt ausgeben. -n nummeriert die Zeilen.', examples: ['cat README.txt', 'cat -n datei.conf'] },
  { key: 'mkdir', cmd: 'mkdir', category: 'Dateien', desc: 'Verzeichnis anlegen. -p legt fehlende Zwischenordner mit an.', examples: ['mkdir config', 'mkdir -p a/b/c'] },
  { key: 'cp', cmd: 'cp', category: 'Dateien', desc: 'Kopieren: cp QUELLE ZIEL. -r für ganze Verzeichnisse.', examples: ['cp a.conf a.conf.bak', 'cp -r logs/ /tmp/'] },
  { key: 'mv', cmd: 'mv', category: 'Dateien', desc: 'Verschieben oder umbenennen: mv ALT NEU.', examples: ['mv alt.txt neu.txt', 'mv datei /tmp/'] },
  { key: 'rm', cmd: 'rm', category: 'Dateien', desc: 'Löschen – endgültig, ohne Papierkorb. -r für Verzeichnisse.', examples: ['rm datei.tmp', 'rm -r altes_verzeichnis'] },
  { key: 'touch', after: 's1-open', cmd: 'touch / echo >', category: 'Dateien', desc: 'Bonus: leere Datei anlegen bzw. Text in eine Datei umleiten (> überschreibt, >> hängt an).', examples: ['touch neu.txt', 'echo "MODE=auto" > x.conf', 'echo "mehr" >> x.conf'] },
  { key: 'tar', cmd: 'tar', category: 'Dateien', desc: 'Archive: -x entpacken, -c erstellen, -t auflisten, -z gzip, -f Datei, -C Zielordner.', examples: ['tar -tf backup.tar.gz', 'tar -xzf backup.tar.gz -C /opt/ziel', 'tar -czf neu.tar.gz ordner/'] },

  { key: 'chmod', cmd: 'chmod', category: 'Rechte', desc: 'Rechte ändern: r lesen, w schreiben, x ausführen – für u(ser), g(roup), o(thers).', examples: ['chmod +x skript.sh', 'chmod 644 datei', 'chmod u+x,go-w datei'] },
  { key: './skript', cmd: './skript.sh', category: 'Rechte', desc: 'Programm im aktuellen Ordner starten (braucht das x-Recht).', examples: ['./repair.sh', '/opt/vault/repair.sh'] },
  { key: 'sudo', cmd: 'sudo', category: 'Rechte', desc: 'Einen einzelnen Befehl mit Root-Rechten ausführen.', examples: ['sudo kill -9 7421', 'sudo rm /var/crash/x.core'] },

  { key: 'grep', cmd: 'grep', category: 'Suche & Pipes', desc: 'Zeilen finden, die ein Muster enthalten. -i egal ob groß/klein, -n Zeilennummern, -r rekursiv.', examples: ['grep ERROR app.log', 'grep -rin "failed" /var/log'] },
  { key: 'find', cmd: 'find', category: 'Suche & Pipes', desc: 'Dateien suchen: nach Name, Typ, …', examples: ['find / -name "*.frag"', 'find /var -type d -name "log*"'] },
  { key: '|', cmd: 'a | b', category: 'Suche & Pipes', desc: 'Pipe: Ausgabe von a wird Eingabe von b.', examples: ['grep -r KEY /var/log | tail -n 1', 'cat auth.log | grep Failed | wc -l'] },
  { key: 'head', cmd: 'head', category: 'Suche & Pipes', desc: 'Anfang einer Datei/Ausgabe zeigen (Standard: 10 Zeilen).', examples: ['head skript.sh', 'head -n 3 datei'] },
  { key: 'tail', cmd: 'tail', category: 'Suche & Pipes', desc: 'Ende einer Datei/Ausgabe zeigen.', examples: ['tail -n 20 syslog', 'grep x log | tail -n 1'] },
  { key: 'tail -f', cmd: 'tail -f', category: 'Suche & Pipes', desc: 'Datei live verfolgen. Abbrechen mit Strg+C.', examples: ['tail -f /var/log/reactor.log'] },
  { key: 'wc', cmd: 'wc -l', category: 'Suche & Pipes', desc: 'Zeilen zählen (auch am Ende einer Pipe).', examples: ['wc -l MANIFEST.txt', 'grep ERROR app.log | wc -l'] },
  { key: 'sort', after: 's2-run', cmd: 'sort / uniq', category: 'Suche & Pipes', desc: 'Bonus: sortieren und Duplikate zählen – ideal für Log-Statistiken.', examples: ['sort namen.txt', 'cut -d" " -f5 auth.log | sort | uniq -c'] },

  { key: 'ps', cmd: 'ps aux', category: 'Prozesse', desc: 'Alle laufenden Prozesse anzeigen (PID, Benutzer, CPU, Speicher).', examples: ['ps aux', 'ps aux | grep daemon'] },
  { key: 'kill', cmd: 'kill', category: 'Prozesse', desc: 'Signal an Prozess senden. Standard TERM (höflich), -9 KILL (sofort).', examples: ['kill 6660', 'kill -9 6660'] },
  { key: 'systemctl', cmd: 'systemctl', category: 'Prozesse', desc: 'Dienste verwalten: status, start, stop, restart.', examples: ['systemctl status reactor', 'sudo systemctl restart reactor'] },

  { key: 'man', cmd: 'man', category: 'System', desc: 'Handbuchseite eines Befehls anzeigen. Kurzform: BEFEHL --help.', examples: ['man ls', 'grep --help'] },
  { key: 'df', cmd: 'df -h', category: 'System', desc: 'Freien Speicherplatz aller Dateisysteme anzeigen.', examples: ['df -h'] },
  { key: 'du', cmd: 'du -sh', category: 'System', desc: 'Platzverbrauch von Verzeichnissen messen.', examples: ['du -sh /var/*', 'du -sh *'] },
];
