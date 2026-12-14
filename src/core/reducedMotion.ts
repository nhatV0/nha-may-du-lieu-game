export class ReducedMotionController {
  private mq: MediaQueryList | null = null;
  private manualOverride = false;
  private listeners = new Set<(reduced: boolean) => void>();

  constructor(initialOverride = false) {
    this.manualOverride = initialOverride;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.mq.addEventListener('change', this.handleChange);
    }
    this.syncDocumentClass();
  }

  private handleChange = (): void => {
    this.syncDocumentClass();
    const val = this.isReduced();
    this.listeners.forEach((cb) => cb(val));
  };

  public isReduced(): boolean {
    return this.manualOverride || Boolean(this.mq?.matches);
  }

  public setManualOverride(val: boolean): void {
    this.manualOverride = val;
    this.syncDocumentClass();
    const reduced = this.isReduced();
    this.listeners.forEach((cb) => cb(reduced));
  }

  public getManualOverride(): boolean {
    return this.manualOverride;
  }

  private syncDocumentClass(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('reduced-motion', this.isReduced());
    }
  }

  public subscribe(cb: (reduced: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public destroy(): void {
    if (this.mq) {
      this.mq.removeEventListener('change', this.handleChange);
    }
    this.listeners.clear();
  }
}
