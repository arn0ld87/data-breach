/**
 * Plays pre-generated TUX-9 voice clips (public/voice/<id>.mp3, generated with fish.audio).
 * Everything degrades gracefully: without clips the game is fully playable with text only.
 */
export class Voice {
  private ids = new Set<string>();
  private current: HTMLAudioElement | null = null;
  private resolveCurrent: ((ok: boolean) => void) | null = null;
  private muted = false;
  private base = `${import.meta.env.BASE_URL}voice/`;

  async load(): Promise<void> {
    try {
      const res = await fetch(`${this.base}manifest.json`, { cache: 'no-cache' });
      if (!res.ok) return;
      const list = (await res.json()) as string[];
      if (Array.isArray(list)) this.ids = new Set(list);
    } catch {
      /* no voice clips available */
    }
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stop();
  }

  /** Resolves true when the clip finished playing, false if it was unavailable/blocked/stopped. */
  play(id: string): Promise<boolean> {
    this.stop();
    if (this.muted || !this.ids.has(id)) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const a = new Audio(`${this.base}${id}.mp3`);
      a.volume = 0.9;
      this.current = a;
      const done = (ok: boolean): void => {
        if (this.current === a) {
          this.current = null;
          this.resolveCurrent = null;
        }
        resolve(ok);
      };
      this.resolveCurrent = done;
      a.addEventListener('ended', () => done(true), { once: true });
      a.addEventListener('error', () => done(false), { once: true });
      a.play().catch(() => done(false));
    });
  }

  stop(): void {
    const a = this.current;
    const r = this.resolveCurrent;
    this.current = null;
    this.resolveCurrent = null;
    if (a) {
      a.pause();
      a.src = '';
    }
    r?.(false);
  }
}
