# Data Breach · Komplettlösung

> **Spoiler-Warnung:** Diese Datei enthält die vollständige Lösung aller 28 Schritte samt Codes und Passwörtern.
> Wer das Spiel zum Lernen spielt, nutzt zuerst `hint` im Terminal oder die Taste `T`.

Alle Befehle der Reihe nach. Terminal öffnen: am Terminal `E` drücken oder überall `TAB`.
Jeder Sektor hat sein eigenes System; nach dem letzten Befehl eines Sektors mit `ESC` schließen und durch die geöffnete Tür gehen.

## Sektor 1 · Storage Bay

```bash
pwd
ls
cat README.txt
cd /srv/storage
ls -la maintenance
cat maintenance/.access_code
mkdir /srv/airlock/config
cp /opt/backup/airlock.conf.bak /srv/airlock/config/
mv /srv/airlock/config/airlock.conf.bak /srv/airlock/config/airlock.conf
airlock open 7391
```

Beleg (optional): `grep RW-1042 /var/log/update.log`

Danach durch die Schleuse „02 Security Hub“ gehen.

## Sektor 2 · Security Hub

```bash
grep KEYFRAG_A /var/log/security/auth.log
find / -name "*.frag"
cat /usr/share/misc/.cache/beta.frag
grep -r KEYFRAG_C /var/log | tail -n 1
vault unlock K9X-7QM-T4Z
head /opt/vault/repair_shutters.sh
chmod +x /opt/vault/repair_shutters.sh
/opt/vault/repair_shutters.sh
```

Beleg (optional): `cat ~/freigaben/RW-1042.txt`

Danach durch die aufgefahrenen Schotts zum Reaktor gehen.

## Sektor 3 · Core Reactor

```bash
tail -f /var/log/reactor.log
```

Ein paar Zeilen laufen lassen, dann mit `Strg+C` abbrechen.

```bash
ps aux
kill -9 6660
sudo kill -9 7421
```

Beim ersten `sudo` fragt das Terminal nach dem Passwort: `kernel09`

```bash
df -h
du -sh /var/*
sudo rm /var/crash/rogue_daemon.core
wc -l /backup/MANIFEST.txt
tar -xzf /backup/core_backup.tar.gz -C /opt/reactor
sudo systemctl restart reactor
```

Beleg (optional): `cat /var/log/change.log`

## Wenn etwas hakt

- `mission` zeigt das aktuelle Ziel, `hint` gibt einen Tipp (dreimal für die volle Lösung).
- Am sichersten in der Reihenfolge oben tippen; der Tresor und das Skript in Sektor 2 gibt es erst nach den Fragmenten.
- Die drei Belege sind freiwillig und füllen nur die Zeile „Belege gesichert“ am Ende.

## Wenn etwas Wichtiges gelöscht wurde

```bash
rollback
```

Stellt das System der aktuellen Station aus dem Abbild wieder her und zieht alle schon gelösten Schritte nach.
Der Fortschritt bleibt, selbst angelegte Dateien auf diesem System gehen verloren.
