# Data Breach

Lernspiel, in dem der Spieler eine havarierte Anlage über eine Linux-Shell repariert. Die Begriffe gelten für das
Web-Spiel und den Unreal-Port gleichermaßen.

## Welt

**Sektor**:
Einer der drei Räume der Anlage: Storage Bay, Security Hub, Core Reactor.
_Avoid_: Level, Raum, Zone

**Interaktionspunkt**:
Etwas im Sektor, das der Spieler ansehen und benutzen kann, z. B. Terminal, Tresor oder Schleuse.
_Avoid_: Objekt, Hotspot, Interactable

**Effekt**:
Dauerhafte Veränderung der Welt, die ein gelöster Schritt auslöst und die mit dem Spielstand gespeichert wird.
_Avoid_: Event, Animation, Fx

**Puls**:
Kurze, wiederholbare Reaktion der Welt auf eine Eingabe, die nichts speichert.
_Avoid_: Effekt, Flash, Feedback

**Rohbau**:
Ein Sektor aus Engine-Grundformen ohne endgültige Assets, mit allen Interaktionspunkten, Effekten und Pulsen.
_Avoid_: Greybox, Prototyp, Platzhalter

## Missionen

**Station**:
Die Folge von Schritten, die der Spieler am Terminal eines Sektors löst.
_Avoid_: Mission, Level, Quest

**Schritt**:
Eine einzelne Aufgabe einer Station, gelöst durch einen passenden Shell-Befehl.
_Avoid_: Step, Aufgabe, Task
