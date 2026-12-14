#!/usr/bin/env python3
"""Plays Kernel Breach from the main menu to the victory screen with agent-desktop key presses.

Run `node qa/record-run.mjs` first: it opens the game in Chromium, films the page and writes
qa/recording/state.json, which this script reads to know where the player is.

Menu, terminal and every command are typed with `agent-desktop press --app ...`. What it cannot
deliver to a window that is not frontmost is handed to the recorder instead (qa/recording/ASSIST)
and listed at the end of the run: the `|` character (AltGr on a German layout), Ctrl+C, and the
held W/A/S/D keys for walking (agent-desktop only sends taps without a session).
"""
import json
import math
import os
import subprocess
import sys
import time

APP = "Google Chrome for Testing"
REC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "recording")
STATE = os.path.join(REC, "state.json")
ASSIST = os.path.join(REC, "ASSIST")

COMBO = {" ": "space", "_": "shift+-", '"': "shift+2", ":": "shift+."}
DIRECT = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-.=")
assisted: list[str] = []
sent = 0
held_ms = 0


def state() -> dict:
    for _ in range(50):
        try:
            with open(STATE) as f:
                return json.load(f)
        except (OSError, ValueError):
            time.sleep(0.05)
    raise SystemExit("no state file: is qa/record-run.mjs running?")


def fresh() -> dict:
    """State written after now (the recorder refreshes it about twice a second)."""
    m = os.path.getmtime(STATE)
    for _ in range(60):
        time.sleep(0.05)
        if os.path.getmtime(STATE) != m:
            break
    return state()


def press(combo: str) -> bool:
    global sent
    r = subprocess.run(["agent-desktop", "press", "--app", APP, combo], capture_output=True, text=True)
    ok = '"ok":true' in r.stdout.replace(" ", "")
    if ok:
        sent += 1
    return ok


def assist(line: str, why: str) -> None:
    assisted.append(why)
    with open(ASSIST, "w") as f:
        f.write(line)
    for _ in range(100):
        if not os.path.exists(ASSIST):
            break
        time.sleep(0.05)
    time.sleep(0.15)


def hold(key: str, ms: int) -> None:
    """Held movement key. agent-desktop only sends taps here, so the recorder holds it."""
    global held_ms
    held_ms += ms
    with open(ASSIST, "w") as f:
        f.write(f"hold:{key}:{ms}")
    for _ in range(200):
        if not os.path.exists(ASSIST):
            break
        time.sleep(0.05)
    time.sleep(ms / 1000 + 0.1)


def type_text(text: str) -> None:
    for ch in text:
        if ch in DIRECT:
            good = press(ch)
        elif ch in COMBO:
            good = press(COMBO[ch])
        else:
            good = False
        if not good:
            assist(f"type:{ch}", f"character {ch!r}")
        time.sleep(0.03)


def wait_for(pred, timeout: float) -> dict:
    end = time.time() + timeout
    s = fresh()
    while time.time() < end and not pred(s):
        s = fresh()
    return s


def command(cmd: str, settle: float = 2.2, password: str | None = None) -> None:
    before = state()
    type_text(cmd)
    press("return")
    if password:
        time.sleep(1.0)
        type_text(password)
        press("return")
    s = wait_for(lambda x: x.get("current") != before.get("current") or x.get("done") != before.get("done"), 8)
    print(f"  {cmd:<62} -> {s.get('current')} ({s.get('done')}/28)", flush=True)
    time.sleep(settle)


def open_deck() -> None:
    for _ in range(4):
        if state().get("terminalOpen"):
            return
        press("tab")
        wait_for(lambda x: x.get("terminalOpen"), 3)
    raise SystemExit("terminal did not open")


def close_deck() -> None:
    for _ in range(4):
        if not state().get("terminalOpen"):
            return
        press("escape")
        wait_for(lambda x: not x.get("terminalOpen"), 3)


def walk_to(tx: float, tz: float, until=None, timeout: float = 150) -> bool:
    """Walk with W/A/S/D taps (no mouse look): pick the key that points best at the target."""
    end = time.time() + timeout
    stuck = 0
    side = "a"
    while time.time() < end:
        s = fresh()
        if s.get("menu") or s.get("terminalOpen"):
            press("escape")
            continue
        if until and until(s):
            return True
        p = s["pose"]
        dx, dz = tx - p["x"], tz - p["z"]
        dist = math.hypot(dx, dz)
        if dist < 1.3 and not until:
            return True
        fwd = (-math.sin(p["yaw"]) * dx - math.cos(p["yaw"]) * dz) / max(dist, 1e-6)
        right = (math.cos(p["yaw"]) * dx - math.sin(p["yaw"]) * dz) / max(dist, 1e-6)
        key = ("w" if fwd > 0 else "s") if abs(fwd) >= abs(right) else ("d" if right > 0 else "a")
        hold(key, 800 if dist > 4 else 400 if dist > 2 else 180)
        q = fresh()["pose"]
        moved = math.hypot(q["x"] - p["x"], q["z"] - p["z"])
        if moved < 0.04:
            stuck += 1
            if stuck >= 2:  # something in the way: step sideways, other side next time
                hold(side, 900)
                side = "d" if side == "a" else "a"
                stuck = 0
        else:
            stuck = 0
    return False


def main() -> None:
    s = state()
    if not s.get("menu"):
        raise SystemExit("game is not on the main menu")
    print("start: Neues Spiel", flush=True)
    press("return")
    wait_for(lambda x: x.get("mode") == "play", 10)
    time.sleep(9)  # Alex introduces himself

    print("sector 1", flush=True)
    open_deck()
    for c in ["pwd", "ls", "cat README.txt", "cd /srv/storage", "ls -la maintenance"]:
        command(c)
    command("cat maintenance/.access_code", settle=7)
    command("grep RW-1042 /var/log/update.log", settle=5)
    command("mkdir /srv/airlock/config")
    command("cp /opt/backup/airlock.conf.bak /srv/airlock/config/")
    command("mv /srv/airlock/config/airlock.conf.bak /srv/airlock/config/airlock.conf", settle=8)
    command("airlock open 7391", settle=10)
    close_deck()
    print("walk to sector 2", flush=True)
    walk_to(0, -16.5)
    if not walk_to(0, -27.5, until=lambda x: x.get("sector") == 2 and x["pose"]["z"] < -26.5):
        raise SystemExit("did not reach sector 2")
    time.sleep(8)

    print("sector 2", flush=True)
    open_deck()
    command("grep KEYFRAG_A /var/log/security/auth.log", settle=7)
    command("find / -name beta.frag")
    command("cat /usr/share/misc/.cache/beta.frag", settle=7)
    command("grep -r KEYFRAG_C /var/log | tail -n 1", settle=7)
    command("cat /home/operator/freigaben/RW-1042.txt", settle=5)
    command("vault unlock K9X-7QM-T4Z", settle=9)
    command("head /opt/vault/repair_shutters.sh", settle=4)
    command("chmod 755 /opt/vault/repair_shutters.sh")
    command("/opt/vault/repair_shutters.sh", settle=11)
    close_deck()
    print("walk to sector 3", flush=True)
    walk_to(0, -38.5)
    if not walk_to(0, -49.5, until=lambda x: x.get("sector") == 3 and x["pose"]["z"] < -48.5):
        raise SystemExit("did not reach sector 3")
    time.sleep(8)

    print("sector 3", flush=True)
    open_deck()
    type_text("tail -f /var/log/reactor.log")
    press("return")
    time.sleep(5)
    if not press("ctrl+c"):
        assist("press:Control+c", "Ctrl+C to stop tail -f")
    time.sleep(2.5)
    print(f"  tail -f + Ctrl+C -> {fresh().get('current')}", flush=True)
    command("ps aux", settle=3)
    command("kill -9 6660", settle=10)
    command("sudo kill -9 7421", settle=9, password="kernel09")
    command("cat /var/log/change.log", settle=5)
    command("df -h")
    command("du -sh /var/crash")
    command("sudo rm /var/crash/rogue_daemon.core")
    command("wc -l /backup/MANIFEST.txt")
    command("tar -xzf /backup/core_backup.tar.gz -C /opt/reactor", settle=9)
    command("sudo systemctl restart reactor", settle=4)
    s = wait_for(lambda x: x.get("victory"), 60)
    time.sleep(6)
    print(json.dumps({"victory": s.get("victory"), "done": s.get("done"), "evidence": s.get("evidence"), "errors": s.get("errors"),
                      "keys_via_agent_desktop": sent, "assisted": assisted, "walking_held_by_recorder_s": round(held_ms / 1000)}, ensure_ascii=False), flush=True)
    sys.exit(0 if s.get("victory") else 1)


if __name__ == "__main__":
    main()
