const MUTE_KEY = 'blindrank_muted_v1';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.muted = window.localStorage.getItem(MUTE_KEY) === 'true';
      } catch {
        this.muted = false;
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    try {
      window.localStorage.setItem(MUTE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainPeak: number, delay = 0, freqEnd?: number) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Soft tactile card snap when placing into a rank slot */
  public playPlace(rankIndex: number) {
    const baseFreq = 260 + Math.max(0, 10 - rankIndex) * 26;
    this.tone(baseFreq, 0.09, 'triangle', 0.09, 0, baseFreq * 1.18);
    this.tone(baseFreq * 1.5, 0.07, 'sine', 0.04, 0.03);
  }

  /** Crisp card deal slide */
  public playDeal() {
    this.tone(210, 0.08, 'sine', 0.05, 0, 320);
  }

  /** Subtle double-note for skip or swap */
  public playLifeline() {
    this.tone(360, 0.08, 'triangle', 0.07, 0, 290);
    this.tone(440, 0.1, 'sine', 0.06, 0.07, 520);
  }

  /** Gentle chime when voting */
  public playVote() {
    this.tone(523.25, 0.11, 'sine', 0.07, 0);
    this.tone(659.25, 0.14, 'sine', 0.06, 0.06);
  }

  /** Warm chord on reveal / winner announcement */
  public playReveal() {
    this.tone(392.0, 0.24, 'triangle', 0.06, 0);
    this.tone(493.88, 0.24, 'sine', 0.05, 0.07);
    this.tone(587.33, 0.3, 'sine', 0.06, 0.14);
    this.tone(783.99, 0.36, 'sine', 0.05, 0.21);
  }
}

export const soundFX = new SoundEngine();
