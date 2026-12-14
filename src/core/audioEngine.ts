export class AudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  public setEnabled(val: boolean): void {
    this.enabled = val;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled) return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public playTone(freq: number, duration = 0.09, type: OscillatorType = 'sine', volume = 0.07): void {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // Ignore audio errors
    }
  }

  public playClick(): void {
    this.playTone(540, 0.055, 'sine', 0.05);
  }

  public playStar(): void {
    this.playTone(880, 0.12, 'triangle', 0.08);
    window.setTimeout(() => this.playTone(1174, 0.16, 'triangle', 0.075), 85);
  }

  public playVictory(): void {
    this.playTone(659, 0.11, 'triangle', 0.08);
    window.setTimeout(() => this.playTone(880, 0.13, 'triangle', 0.08), 100);
    window.setTimeout(() => this.playTone(1046, 0.22, 'triangle', 0.085), 210);
  }

  public playError(): void {
    this.playTone(195, 0.18, 'sawtooth', 0.065);
  }

  public playAlarmTick(): void {
    this.playTone(290, 0.08, 'square', 0.038);
  }

  public destroy(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
