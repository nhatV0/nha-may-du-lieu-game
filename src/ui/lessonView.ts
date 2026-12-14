import type { LoadedAssetCache } from '../config/assets';
import type { AudioEngine } from '../core/audioEngine';
import type { ReducedMotionController } from '../core/reducedMotion';
import { recordStageStars } from '../core/saveManager';
import type {
  EvaluationResult,
  LessonFsmState,
  LessonSpec,
  PyBotPose,
  SaveDataV1,
  TraceStep,
} from '../core/types';
import { ZONE_META } from '../data/mapNodes';
import { NaturalBlinkController, drawPyBot10Rig } from '../engine/pybotRig';
import { evaluateLessonProgram } from '../engine/pythonEvaluator';
import { escapeHtml, highlightPython } from '../engine/syntaxHighlight';
import { ActRunner, Vfx2dJuiceEngine } from '../engine/vfx2dJuice';
import { ICONS } from './icons';

export interface LessonViewCallbacks {
  onBackToMap: () => void;
  onToggleSound: () => void;
  onToggleReducedMotion: () => void;
}

export class LessonView {
  private root: HTMLElement;
  private lesson: LessonSpec;
  private save: SaveDataV1;
  private assets: LoadedAssetCache;
  private audio: AudioEngine;
  private motion: ReducedMotionController;
  private cb: LessonViewCallbacks;

  private stage: 1 | 2 | 3 = 1;
  private fsm: LessonFsmState = 'IDLE';
  private speed: 1 | 2 = 1;

  private placedIds: string[] = [];
  private debugSelections: Record<number, string> = {};
  private activeDebugLine: number | null = null;
  private freeCode: string;

  private earnedMilestones: Record<1 | 2 | 3, Set<string>> = {
    1: new Set(),
    2: new Set(),
    3: new Set(),
  };

  private lastEval: EvaluationResult | null = null;
  private stepCursor = 0;
  private traceRows: TraceStep[] = [];
  private activeLineIdx: number | null = null;
  private tankRatio = 0;
  private targetTankRatio = 0;
  private tankDisplayText = '0';
  private hudStatusText = 'Sẵn sàng';
  private hudOutputText = '—';
  private hudVarsText = '—';
  private hudIterCount = 0;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private startTime = performance.now();
  private lastFrame = performance.now();
  private beltPhase = 0;
  private blink = new NaturalBlinkController();
  private vfx = new Vfx2dJuiceEngine();
  private act = new ActRunner();

  private simTimer: number | null = null;
  private panicInterval: number | null = null;
  private toastTimer: number | null = null;

  constructor(
    root: HTMLElement,
    lesson: LessonSpec,
    save: SaveDataV1,
    assets: LoadedAssetCache,
    audio: AudioEngine,
    motion: ReducedMotionController,
    cb: LessonViewCallbacks
  ) {
    this.root = root;
    this.lesson = lesson;
    this.save = save;
    this.assets = assets;
    this.audio = audio;
    this.motion = motion;
    this.cb = cb;

    this.freeCode = lesson.stage3.starterCode;
    for (const ln of lesson.stage2.lines) {
      if (ln.editable) {
        this.debugSelections[ln.lineNo] = ln.text;
        if (this.activeDebugLine === null) this.activeDebugLine = ln.lineNo;
      }
    }

    this.renderShell();
    this.bindEvents();
    this.switchStage(1);
    this.startLoop();
  }

  private renderShell(): void {
    const zc = ZONE_META[this.lesson.zone];
    const reduced = this.motion.isReduced();

    this.root.innerHTML = `
      <div class="mx-auto flex min-h-[100dvh] max-w-[1260px] flex-col gap-2.5 p-2.5 md:p-3.5">
        <header class="flex items-center justify-between gap-2 rounded-2xl border border-[#2A3A52] bg-[#111C30] px-3 py-2 shadow-md">
          <div class="flex min-w-0 items-center gap-2.5">
            <button id="btnBackMap" type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A3A52] bg-[#162236] px-3 text-xs font-bold text-slate-100 transition hover:bg-[#1E2E4A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95">
              ${ICONS.back}
              <span>Bản đồ</span>
            </button>
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="rounded-full px-2 py-0.5 text-[10.5px] font-extrabold" style="background:${zc.bgBadge};color:${zc.textBadge}">${zc.name}</span>
                <h1 class="truncate text-sm font-extrabold text-white md:text-base">${escapeHtml(this.lesson.fullTitle)}</h1>
              </div>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <button id="btnOpenTrace" type="button" title="Bảng vết biến (Trace Table)" aria-label="Bảng vết biến"
              class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2A3A52] bg-[#162236] text-sky-300 transition hover:bg-[#1E2E4A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95">
              ${ICONS.trace}
            </button>
            <button id="btnLessonReduced" type="button" title="Giảm chuyển động (prefers-reduced-motion)" aria-label="Giảm chuyển động"
              class="inline-flex h-11 w-11 items-center justify-center rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95 ${
                reduced
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-[#2A3A52] bg-[#162236] text-slate-200 hover:bg-[#1E2E4A]'
              }">
              ${ICONS.motion}
            </button>
            <button id="btnLessonSound" type="button" title="Bật/Tắt âm thanh" aria-label="Bật hoặc tắt âm thanh"
              class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2A3A52] bg-[#162236] text-slate-100 transition hover:bg-[#1E2E4A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95">
              ${this.audio.isEnabled() ? ICONS.soundOn : ICONS.soundOff}
            </button>
          </div>
        </header>

        <main class="grid flex-1 grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)]">
          <section class="flex flex-col gap-2.5">
            <div class="relative flex items-center justify-between gap-3 rounded-2xl border border-amber-300/60 border-l-[6px] border-l-amber-400 bg-white px-3.5 py-2.5 text-slate-900 shadow-md">
              <div id="missionText" class="text-sm font-extrabold leading-snug md:text-[15px]"></div>
              <div class="flex shrink-0 items-center gap-2">
                <div id="missionStars" class="flex items-center gap-0.5 rounded-full border border-amber-200 bg-amber-50/70 px-2 py-1" aria-label="Tiến độ sao chặng"></div>
                <button id="btnHintBulb" type="button" title="Gợi ý" aria-label="Mở gợi ý"
                  class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-amber-300 bg-amber-100 text-amber-700 transition hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 active:scale-95">
                  ${ICONS.lightbulb}
                </button>
              </div>
              <div id="hintPopover" class="pointer-events-none absolute right-0 top-[calc(100%+8px)] z-40 w-[min(350px,90vw)] -translate-y-1 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs leading-relaxed text-slate-100 opacity-0 shadow-2xl transition"></div>
            </div>

            <div id="factoryWrap" class="relative overflow-hidden rounded-2xl border-2 border-[#253652] bg-[#0B1220] shadow-xl transition">
              <div id="hazardOverlay" class="hazard-overlay pointer-events-none absolute inset-0 z-20 opacity-0 transition"></div>

              <div id="starToast" class="pointer-events-none absolute right-3 top-3 z-30 flex -translate-y-2 scale-90 items-center gap-2 rounded-full border border-amber-400 bg-slate-950/95 px-3 py-1.5 text-xs font-bold text-amber-100 opacity-0 shadow-xl transition">
                <span id="starToastBadge" class="font-black text-amber-400">+1 ★</span>
                <span id="starToastMsg"></span>
              </div>

              <div class="grid grid-cols-4 gap-1.5 border-b border-[#1E293B] bg-[#0F172A] px-3 py-2">
                <div class="rounded-lg border border-[#253652] bg-[#162236] px-2 py-1">
                  <div class="text-[10px] font-bold uppercase text-slate-400">Biến</div>
                  <div id="hudVars" class="code-font truncate text-xs font-extrabold text-sky-300">—</div>
                </div>
                <div class="rounded-lg border border-[#253652] bg-[#162236] px-2 py-1">
                  <div class="text-[10px] font-bold uppercase text-slate-400">Đầu ra</div>
                  <div id="hudOutput" class="code-font truncate text-xs font-extrabold text-emerald-300">—</div>
                </div>
                <div class="rounded-lg border border-[#253652] bg-[#162236] px-2 py-1">
                  <div class="text-[10px] font-bold uppercase text-slate-400">Trạng thái</div>
                  <div id="hudCond" class="code-font truncate text-xs font-extrabold text-amber-300">Sẵn sàng</div>
                </div>
                <div class="rounded-lg border border-[#253652] bg-[#162236] px-2 py-1">
                  <div class="text-[10px] font-bold uppercase text-slate-400">Bước</div>
                  <div id="hudIter" class="code-font text-xs font-extrabold text-slate-100">0</div>
                </div>
              </div>

              <div class="relative aspect-[16/9.2] min-h-[225px] w-full bg-[#09111F]">
                <canvas id="factoryCanvas" class="block h-full w-full"></canvas>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2A3A52] bg-[#111C30] px-3 py-2 shadow-md">
              <div class="flex flex-wrap items-center gap-2">
                <button id="btnRun" type="button"
                  class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-extrabold text-white shadow-md transition hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 active:scale-95 disabled:opacity-45">
                  ${ICONS.play}
                  <span>Chạy</span>
                </button>
                <button id="btnStep" type="button"
                  class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A3A52] bg-[#162236] px-3.5 text-xs font-bold text-slate-100 transition hover:bg-[#1E2E4A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95 disabled:opacity-45">
                  ${ICONS.step}
                  <span>Từng bước</span>
                </button>
                <button id="btnEmergencyStop" type="button"
                  class="anim-urgent hidden min-h-[44px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-black text-white shadow-lg shadow-red-600/40 transition hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300 active:scale-95">
                  <span>NGẮT KHẨN CẤP (Ctrl+C)</span>
                </button>
              </div>

              <div class="flex items-center gap-2">
                <div class="inline-flex rounded-xl border border-[#2A3A52] bg-[#0B1220] p-1" role="group" aria-label="Tốc độ mô phỏng">
                  <button type="button" data-speed="1" class="speed-btn min-h-[34px] min-w-[38px] rounded-lg bg-blue-600 text-xs font-bold text-white">1x</button>
                  <button type="button" data-speed="2" class="speed-btn min-h-[34px] min-w-[38px] rounded-lg text-xs font-bold text-slate-400">2x</button>
                </div>
                <button id="btnResetSim" type="button" title="Đặt lại mô phỏng" aria-label="Đặt lại mô phỏng"
                  class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2A3A52] bg-[#162236] text-slate-200 transition hover:bg-[#1E2E4A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95">
                  ${ICONS.reset}
                </button>
              </div>
            </div>
          </section>

          <section class="flex flex-col gap-2.5">
            <nav class="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#2A3A52] bg-[#111C30] p-1.5" aria-label="Chọn chặng">
              <button type="button" data-stage="1" class="stage-tab min-h-[44px] rounded-xl text-xs font-extrabold transition"></button>
              <button type="button" data-stage="2" class="stage-tab min-h-[44px] rounded-xl text-xs font-extrabold transition"></button>
              <button type="button" data-stage="3" class="stage-tab min-h-[44px] rounded-xl text-xs font-extrabold transition"></button>
            </nav>

            <div class="flex flex-col gap-3 rounded-2xl border border-[#2A3A52] bg-white p-3.5 text-slate-900 shadow-lg">
              <div id="stage1Box" class="flex flex-col gap-3">
                <div id="blockBoard" class="flex min-h-[208px] flex-col gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-2.5"></div>
                <div id="blockPalette" class="grid grid-cols-2 gap-2"></div>
              </div>

              <div id="stage2Box" class="hidden">
                <div id="debugEditor" class="dark-code flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-[#0B1120] p-3"></div>
              </div>

              <div id="stage3Box" class="hidden flex-col gap-2.5">
                <textarea id="codeEditor" spellcheck="false" autocomplete="off" autocapitalize="off"
                  class="code-editor min-h-[195px] w-full resize-y rounded-xl border-2 border-slate-700 bg-[#0B1120] p-3.5 text-sm leading-relaxed text-slate-100 outline-none focus:border-sky-400"></textarea>
                <div id="quickKeysRow" class="flex flex-wrap gap-1.5"></div>
              </div>

              <div id="evalFeedbackBox" class="hidden rounded-xl border px-3 py-2.5 text-xs font-semibold leading-relaxed"></div>
            </div>
          </section>
        </main>
      </div>

      <!-- Trace Table Modal (QA-06: backdrop click & Escape dismiss) -->
      <div id="traceModal" class="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-slate-950/70 p-4 opacity-0 transition" role="dialog" aria-modal="true" aria-labelledby="traceModalTitle">
        <div class="w-full max-w-lg rounded-2xl border border-[#2A3A52] bg-[#111C30] p-4 text-slate-100 shadow-2xl">
          <div class="mb-3 flex items-center justify-between">
            <h2 id="traceModalTitle" class="text-sm font-extrabold text-white">Bảng vết biến (Trace Table)</h2>
            <button id="btnCloseTrace" type="button" aria-label="Đóng bảng vết" class="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#2A3A52] bg-[#162236] text-slate-200 hover:bg-[#1E2E4A]">${ICONS.close}</button>
          </div>
          <div class="max-h-72 overflow-auto rounded-xl border border-[#2A3A52]">
            <table class="w-full border-collapse text-left text-xs">
              <thead class="bg-[#162236] text-slate-300">
                <tr>
                  <th class="px-2.5 py-2">Bước</th>
                  <th class="px-2.5 py-2">Biến</th>
                  <th class="px-2.5 py-2">Điều kiện / Lệnh</th>
                  <th class="px-2.5 py-2">Hành động</th>
                </tr>
              </thead>
              <tbody id="traceTableBody" class="divide-y divide-[#1E293B]"></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Stage Star Rating Modal (QA-06: backdrop click & Escape dismiss) -->
      <div id="ratingModal" class="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-slate-950/75 p-4 opacity-0 transition" role="dialog" aria-modal="true" aria-labelledby="ratingModalTitle">
        <div class="w-full max-w-md rounded-2xl border border-[#2A3A52] bg-white p-5 text-center text-slate-900 shadow-2xl">
          <h2 id="ratingModalTitle" class="text-lg font-extrabold text-slate-900">Hoàn thành Chặng!</h2>
          <div id="ratingStarsBig" class="my-3 flex justify-center gap-2"></div>
          <p id="ratingDesc" class="mb-4 text-sm leading-relaxed text-slate-600"></p>
          <div class="flex justify-center gap-2">
            <button id="btnReplayStage" type="button" class="min-h-[44px] rounded-xl border border-slate-300 bg-slate-100 px-4 text-xs font-bold text-slate-800 hover:bg-slate-200">Làm lại</button>
            <button id="btnAdvanceStage" type="button" class="min-h-[44px] rounded-xl bg-blue-600 px-4 text-xs font-extrabold text-white shadow-md hover:bg-blue-500">Tiếp tục</button>
          </div>
        </div>
      </div>
    `;

    this.canvas = this.root.querySelector<HTMLCanvasElement>('#factoryCanvas');
    this.ctx = this.canvas?.getContext('2d') || null;
  }

  private bindEvents(): void {
    this.root.querySelector('#btnBackMap')?.addEventListener('click', () => {
      this.audio.playClick();
      this.cb.onBackToMap();
    });
    this.root.querySelector('#btnLessonSound')?.addEventListener('click', () => this.cb.onToggleSound());
    this.root.querySelector('#btnLessonReduced')?.addEventListener('click', () => {
      this.audio.playClick();
      this.cb.onToggleReducedMotion();
    });

    this.root.querySelector('#btnRun')?.addEventListener('click', () => this.startRun(false));
    this.root.querySelector('#btnStep')?.addEventListener('click', () => this.startRun(true));
    this.root.querySelector('#btnEmergencyStop')?.addEventListener('click', () => this.handleEmergencyStop());
    this.root.querySelector('#btnResetSim')?.addEventListener('click', () => {
      this.audio.playClick();
      this.resetSimulation();
    });

    this.root.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.speed = Number(btn.dataset.speed) as 1 | 2;
        this.root.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((b) => {
          const active = Number(b.dataset.speed) === this.speed;
          b.className = active
            ? 'speed-btn min-h-[34px] min-w-[38px] rounded-lg bg-blue-600 text-xs font-bold text-white'
            : 'speed-btn min-h-[34px] min-w-[38px] rounded-lg text-xs font-bold text-slate-400';
        });
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('.stage-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.switchStage(Number(btn.dataset.stage) as 1 | 2 | 3);
      });
    });

    const hintBtn = this.root.querySelector('#btnHintBulb');
    const hintPop = this.root.querySelector('#hintPopover');
    hintBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.playClick();
      hintPop?.classList.toggle('opacity-0');
      hintPop?.classList.toggle('pointer-events-none');
      hintPop?.classList.toggle('-translate-y-1');
    });
    document.addEventListener('click', this.handleDocClick);

    // Trace modal + backdrop click dismiss (QA-06)
    const traceModal = this.root.querySelector('#traceModal');
    this.root.querySelector('#btnOpenTrace')?.addEventListener('click', () => this.toggleModal('#traceModal', true));
    this.root.querySelector('#btnCloseTrace')?.addEventListener('click', () => this.toggleModal('#traceModal', false));
    traceModal?.addEventListener('click', (e) => {
      if (e.target === traceModal) this.toggleModal('#traceModal', false);
    });

    // Rating modal + backdrop click dismiss (QA-06)
    const ratingModal = this.root.querySelector('#ratingModal');
    ratingModal?.addEventListener('click', (e) => {
      if (e.target === ratingModal) this.toggleModal('#ratingModal', false);
    });
    this.root.querySelector('#btnReplayStage')?.addEventListener('click', () => {
      this.toggleModal('#ratingModal', false);
      this.resetSimulation();
    });
    this.root.querySelector('#btnAdvanceStage')?.addEventListener('click', () => {
      this.toggleModal('#ratingModal', false);
      if (this.stage < 3) {
        this.switchStage((this.stage + 1) as 1 | 2 | 3);
      } else {
        this.cb.onBackToMap();
      }
    });

    const editor = this.root.querySelector<HTMLTextAreaElement>('#codeEditor');
    if (editor) {
      editor.value = this.freeCode;
      editor.addEventListener('input', () => {
        this.freeCode = editor.value;
        this.fsm = 'THINKING';
      });
      editor.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
          e.preventDefault();
          const start = editor.selectionStart;
          const end = editor.selectionEnd;
          const val = editor.value;
          if (e.shiftKey) {
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            const sel = val.slice(lineStart, end);
            const unind = sel.replace(/^ {1,4}/gm, '');
            editor.value = val.slice(0, lineStart) + unind + val.slice(end);
            editor.selectionStart = Math.max(lineStart, start - 4);
            editor.selectionEnd = lineStart + unind.length;
          } else if (start !== end && val.slice(start, end).includes('\n')) {
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            const sel = val.slice(lineStart, end);
            const ind = sel.replace(/^/gm, '    ');
            editor.value = val.slice(0, lineStart) + ind + val.slice(end);
            editor.selectionStart = start + 4;
            editor.selectionEnd = lineStart + ind.length;
          } else {
            this.insertTextAtCursor(editor, '    ');
          }
          this.freeCode = editor.value;
        } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          const start = editor.selectionStart;
          const val = editor.value;
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          const curLine = val.slice(lineStart, start);
          const indent = (curLine.match(/^ */) || [''])[0];
          const extra = curLine.trimEnd().endsWith(':') ? '    ' : '';
          if (indent || extra) {
            e.preventDefault();
            this.insertTextAtCursor(editor, '\n' + indent + extra);
            this.freeCode = editor.value;
          }
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          this.startRun(false);
        }
      });
    }

    document.addEventListener('keydown', this.handleGlobalKeydown);
  }

  private handleDocClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target?.closest('#btnHintBulb') && !target?.closest('#hintPopover')) {
      const pop = this.root.querySelector('#hintPopover');
      if (pop && !pop.classList.contains('opacity-0')) {
        pop.classList.add('opacity-0', 'pointer-events-none', '-translate-y-1');
      }
    }
  };

  private handleGlobalKeydown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (this.fsm === 'INFINITE_PANIC') {
        e.preventDefault();
        this.handleEmergencyStop();
        return;
      }
      // QA-06: Close open modals on Escape
      this.toggleModal('#traceModal', false);
      this.toggleModal('#ratingModal', false);
      return;
    }
    if (
      this.fsm === 'INFINITE_PANIC' &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'c'
    ) {
      e.preventDefault();
      this.handleEmergencyStop();
    }
  };

  private insertTextAtCursor(el: HTMLTextAreaElement, text: string): void {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    el.selectionStart = el.selectionEnd = start + text.length;
    el.focus();
  }

  private toggleModal(selector: string, open: boolean): void {
    const el = this.root.querySelector(selector);
    if (!el) return;
    el.classList.toggle('opacity-0', !open);
    el.classList.toggle('pointer-events-none', !open);
  }

  private switchStage(st: 1 | 2 | 3): void {
    this.stage = st;
    this.resetSimulation();
    const spec = st === 1 ? this.lesson.stage1 : st === 2 ? this.lesson.stage2 : this.lesson.stage3;

    const mText = this.root.querySelector('#missionText');
    if (mText) mText.textContent = spec.mission;
    const hPop = this.root.querySelector('#hintPopover');
    if (hPop) {
      hPop.textContent = spec.hint;
      hPop.classList.add('opacity-0', 'pointer-events-none', '-translate-y-1');
    }

    this.root.querySelector('#stage1Box')?.classList.toggle('hidden', st !== 1);
    this.root.querySelector('#stage2Box')?.classList.toggle('hidden', st !== 2);
    const s3 = this.root.querySelector('#stage3Box');
    if (s3) {
      s3.classList.toggle('hidden', st !== 3);
      s3.classList.toggle('flex', st === 3);
    }

    this.renderStage1();
    this.renderStage2();
    this.renderStage3QuickKeys();
    this.renderStageTabsAndStars();
  }

  private renderStageTabsAndStars(): void {
    const labels = ['1. Kéo thả', '2. Sửa lỗi', '3. Tự code'];
    const savedTuple = this.save.stageStars[this.lesson.id] || [0, 0, 0];

    this.root.querySelectorAll<HTMLButtonElement>('.stage-tab').forEach((btn) => {
      const n = Number(btn.dataset.stage) as 1 | 2 | 3;
      const count = Math.max(savedTuple[n - 1], this.earnedMilestones[n].size);
      const active = n === this.stage;
      btn.className = active
        ? 'stage-tab min-h-[44px] rounded-xl bg-sky-500 text-xs font-extrabold text-slate-950 shadow-md transition'
        : 'stage-tab min-h-[44px] rounded-xl bg-[#162236] text-xs font-bold text-slate-300 hover:bg-[#1E2E4A] transition';
      btn.innerHTML = `<span>${labels[n - 1]}</span> <span class="ml-1 rounded-full bg-black/20 px-1.5 py-0.5 text-[10px]">${count}/3★</span>`;
    });

    const curCount = Math.max(savedTuple[this.stage - 1], this.earnedMilestones[this.stage].size);
    const starsEl = this.root.querySelector('#missionStars');
    if (starsEl) {
      starsEl.innerHTML = [1, 2, 3].map((i) => (i <= curCount ? ICONS.starFilled : ICONS.starEmpty)).join('');
    }
  }

  private earnMilestone(stage: 1 | 2 | 3, key: string, message: string): void {
    if (this.earnedMilestones[stage].has(key)) return;
    this.earnedMilestones[stage].add(key);
    recordStageStars(this.save, this.lesson.id, stage, this.earnedMilestones[stage].size);
    this.renderStageTabsAndStars();
    this.audio.playStar();
    this.showPopToast('+1 ★', message);
  }

  private showPopToast(badge: string, msg: string): void {
    const toast = this.root.querySelector('#starToast');
    const bEl = this.root.querySelector('#starToastBadge');
    const mEl = this.root.querySelector('#starToastMsg');
    if (!toast || !bEl || !mEl) return;
    bEl.textContent = badge;
    mEl.textContent = msg;
    toast.classList.remove('opacity-0', '-translate-y-2', 'scale-90');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      toast.classList.add('opacity-0', '-translate-y-2', 'scale-90');
    }, 2200);
  }

  private getCategoryBorder(cat: string): string {
    const map: Record<string, string> = {
      init: 'border-l-sky-600',
      loop: 'border-l-violet-600',
      func: 'border-l-indigo-600',
      body: 'border-l-amber-500',
      update: 'border-l-emerald-600',
      io: 'border-l-blue-600',
      trap: 'border-l-rose-600',
    };
    return map[cat] || 'border-l-slate-500';
  }

  private renderStage1(): void {
    const board = this.root.querySelector('#blockBoard');
    const pal = this.root.querySelector('#blockPalette');
    if (!board || !pal) return;

    let indentActive = false;
    if (this.placedIds.length === 0) {
      board.innerHTML = `<div class="m-auto text-center text-xs font-semibold text-slate-400">Chạm vào các khối lệnh Python bên dưới để lắp bảng mạch</div>`;
    } else {
      board.innerHTML = this.placedIds
        .map((id, idx) => {
          const b = this.lesson.stage1.blocks.find((x) => x.id === id)!;
          const isIndented = indentActive && !b.indentAfterBlock && b.category !== 'io';
          if (b.indentAfterBlock) indentActive = true;
          const activeRing =
            this.activeLineIdx === idx ? 'ring-2 ring-cyan-400 bg-cyan-50 border-cyan-500' : 'bg-white border-slate-300';
          return `<div class="anim-pop code-font flex min-h-[38px] items-center justify-between gap-2 rounded-lg border border-l-[5px] px-2.5 py-1.5 text-[13px] font-bold shadow-sm ${this.getCategoryBorder(
            b.category
          )} ${activeRing} ${isIndented ? 'ml-6' : ''}">
            <span>${highlightPython(b.code)}</span>
            <button type="button" data-rm-block="${idx}" aria-label="Gỡ khối"
              class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500 hover:bg-rose-100 hover:text-rose-600">${ICONS.close}</button>
          </div>`;
        })
        .join('');
    }

    pal.innerHTML = this.lesson.stage1.blocks
      .map((b) => {
        const used = this.placedIds.includes(b.id);
        return `<button type="button" data-add-block="${b.id}" ${used ? 'disabled' : ''}
          class="code-font min-h-[46px] rounded-xl border border-slate-300 border-l-[5px] bg-white px-2.5 py-2 text-left text-[13px] font-bold shadow-sm transition hover:-translate-y-0.5 hover:bg-slate-50 active:scale-95 disabled:opacity-25 ${this.getCategoryBorder(
            b.category
          )}">
          ${highlightPython(b.code)}
        </button>`;
      })
      .join('');

    pal.querySelectorAll<HTMLButtonElement>('[data-add-block]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.placedIds.push(btn.dataset.addBlock!);
        this.audio.playClick();
        this.fsm = 'THINKING';
        this.renderStage1();
        // QA-05: Only reward 'setup' when >= 2 valid non-trap blocks are placed
        const validCount = this.placedIds.filter((bid) => {
          const blk = this.lesson.stage1.blocks.find((x) => x.id === bid);
          return blk && blk.category !== 'trap';
        }).length;
        if (validCount >= 2) {
          this.earnMilestone(1, 'setup', 'Lắp khung lệnh khởi đầu');
        }
      });
    });

    board.querySelectorAll<HTMLButtonElement>('[data-rm-block]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.placedIds.splice(Number(btn.dataset.rmBlock), 1);
        this.audio.playClick();
        this.renderStage1();
      });
    });
  }

  private renderStage2(): void {
    const el = this.root.querySelector('#debugEditor');
    if (!el) return;

    el.innerHTML = this.lesson.stage2.lines
      .map((ln, idx) => {
        const isActiveRun = this.activeLineIdx === idx;
        if (!ln.editable) {
          return `<div class="code-font flex min-h-[38px] items-center gap-3 rounded-lg border px-2.5 py-1.5 text-[13px] text-slate-200 ${
            isActiveRun ? 'border-cyan-400 bg-cyan-500/20' : 'border-transparent'
          }">
            <span class="w-4 select-none text-right text-xs text-slate-500">${ln.lineNo}</span>
            <span>${highlightPython(ln.text)}</span>
          </div>`;
        }
        const cur = this.debugSelections[ln.lineNo] ?? ln.text;
        const fixed = cur === ln.correct;
        const selected = this.activeDebugLine === ln.lineNo;

        const strip = selected
          ? `<div class="anim-pop flex flex-wrap gap-1.5 rounded-lg border border-slate-700 bg-[#131E36] p-2 pl-7">
              ${(ln.options || [])
                .map(
                  (opt) => `<button type="button" data-dline="${ln.lineNo}" data-dopt="${encodeURIComponent(opt)}"
                    class="code-font min-h-[38px] rounded-lg border px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
                      cur === opt
                        ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                        : 'border-slate-700 bg-slate-800 text-slate-100 hover:border-sky-400'
                    }">${highlightPython(opt.trim())}</button>`
                )
                .join('')}
            </div>`
          : '';

        return `<div class="flex flex-col gap-1.5">
          <button type="button" data-select-dline="${ln.lineNo}"
            class="code-font flex min-h-[42px] w-full items-center gap-3 rounded-lg border px-2.5 py-1.5 text-left text-[13px] text-slate-100 transition ${
              isActiveRun
                ? 'border-cyan-400 bg-cyan-500/20'
                : fixed
                ? 'border-emerald-500/50 bg-emerald-500/15'
                : 'border-rose-500/50 bg-rose-500/15'
            } ${selected ? 'ring-2 ring-amber-400/75' : ''}">
            <span class="w-4 select-none text-right text-xs text-slate-500">${ln.lineNo}</span>
            <span class="flex-1">${highlightPython(cur)}</span>
            <span class="h-2.5 w-2.5 shrink-0 rounded-full ${fixed ? 'bg-emerald-400' : 'bg-rose-500'}"></span>
          </button>
          ${strip}
        </div>`;
      })
      .join('');

    el.querySelectorAll<HTMLButtonElement>('[data-select-dline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeDebugLine = Number(btn.dataset.selectDline);
        this.renderStage2();
      });
    });

    el.querySelectorAll<HTMLButtonElement>('[data-dopt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lineNo = Number(btn.dataset.dline);
        const chosen = decodeURIComponent(btn.dataset.dopt!);
        this.debugSelections[lineNo] = chosen;
        this.audio.playClick();
        this.fsm = 'THINKING';

        const spec = this.lesson.stage2.lines.find((x) => x.lineNo === lineNo);
        if (spec && chosen === spec.correct) {
          this.earnMilestone(2, `fix_${lineNo}`, `Vá chuẩn lỗi dòng ${lineNo}`);
          const nextBug = this.lesson.stage2.lines.find(
            (x) => x.editable && this.debugSelections[x.lineNo] !== x.correct
          );
          if (nextBug) this.activeDebugLine = nextBug.lineNo;
        }
        this.renderStage2();
      });
    });
  }

  private renderStage3QuickKeys(): void {
    const row = this.root.querySelector('#quickKeysRow');
    const editor = this.root.querySelector<HTMLTextAreaElement>('#codeEditor');
    if (!row || !editor) return;
    editor.value = this.freeCode;
    row.innerHTML = this.lesson.stage3.quickKeys
      .map(
        (k) => `<button type="button" data-qkey="${encodeURIComponent(k)}"
          class="code-font min-h-[38px] rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900 hover:bg-slate-200 active:scale-95">${escapeHtml(k)}</button>`
      )
      .join('');
    row.querySelectorAll<HTMLButtonElement>('[data-qkey]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = decodeURIComponent(btn.dataset.qkey!);
        this.insertTextAtCursor(editor, val === 'Tab' ? '    ' : val);
        this.freeCode = editor.value;
      });
    });
  }

  private collectCurrentLines(): string[] {
    if (this.stage === 1) {
      let indent = false;
      return this.placedIds.map((id) => {
        const b = this.lesson.stage1.blocks.find((x) => x.id === id)!;
        const prefix = indent && !b.indentAfterBlock && b.category !== 'io' ? '    ' : '';
        if (b.indentAfterBlock) indent = true;
        return prefix + b.code;
      });
    }
    if (this.stage === 2) {
      return this.lesson.stage2.lines.map((ln) => (ln.editable ? this.debugSelections[ln.lineNo] : ln.text));
    }
    return this.freeCode.replace(/\r/g, '').split('\n');
  }

  private clearSimTimers(): void {
    if (this.simTimer) window.clearTimeout(this.simTimer);
    if (this.panicInterval) window.clearInterval(this.panicInterval);
    this.simTimer = null;
    this.panicInterval = null;
  }

  private resetSimulation(keepFsm = false): void {
    this.clearSimTimers();
    this.lastEval = null;
    this.stepCursor = 0;
    this.traceRows = [];
    this.activeLineIdx = null;
    this.tankRatio = 0;
    this.targetTankRatio = 0;
    this.tankDisplayText = '0';
    this.hudVarsText = '—';
    this.hudOutputText = '—';
    this.hudStatusText = 'Sẵn sàng';
    this.hudIterCount = 0;
    this.vfx.clear();
    this.vfx.setAura(false, this.lesson.zone);
    this.act.reset();

    if (!keepFsm) this.fsm = 'IDLE';
    this.syncControlsAndHud();
    this.syncTraceTable();
    this.showEvalBanner(null);
    if (this.stage === 1) this.renderStage1();
    if (this.stage === 2) this.renderStage2();
  }

  private syncControlsAndHud(): void {
    const isPanic = this.fsm === 'INFINITE_PANIC';
    const isRunning = this.fsm === 'RUNNING';
    this.root.querySelector('#hazardOverlay')?.classList.toggle('opacity-0', !isPanic);
    this.root.querySelector('#factoryWrap')?.classList.toggle('border-red-500', isPanic);

    const btnRun = this.root.querySelector<HTMLButtonElement>('#btnRun');
    const btnStep = this.root.querySelector<HTMLButtonElement>('#btnStep');
    const btnStop = this.root.querySelector<HTMLButtonElement>('#btnEmergencyStop');
    if (btnRun) btnRun.disabled = isRunning || isPanic;
    if (btnStep) btnStep.disabled = isRunning || isPanic;
    if (btnStop) {
      btnStop.classList.toggle('hidden', !isPanic);
      btnStop.classList.toggle('inline-flex', isPanic);
    }

    const setTxt = (sel: string, val: string) => {
      const el = this.root.querySelector(sel);
      if (el) el.textContent = val;
    };
    setTxt('#hudVars', this.hudVarsText);
    setTxt('#hudOutput', this.hudOutputText);
    setTxt('#hudCond', this.hudStatusText);
    setTxt('#hudIter', String(this.hudIterCount));
  }

  /** QA-02: Escape all dynamic user-derived strings before inserting into innerHTML */
  private syncTraceTable(): void {
    const tbody = this.root.querySelector('#traceTableBody');
    if (!tbody) return;
    if (this.traceRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="px-3 py-4 text-center text-slate-400">Chưa có dữ liệu chạy. Hãy bấm "Chạy" hoặc "Từng bước".</td></tr>`;
      return;
    }
    tbody.innerHTML = this.traceRows
      .map(
        (r) => `<tr>
          <td class="code-font px-2.5 py-1.5 text-slate-300">${r.step}</td>
          <td class="code-font px-2.5 py-1.5 text-sky-300">${escapeHtml(r.varsSnapshot)}</td>
          <td class="code-font px-2.5 py-1.5 text-amber-300">${escapeHtml(r.conditionText)}</td>
          <td class="px-2.5 py-1.5 text-slate-200">${escapeHtml(r.action)}</td>
        </tr>`
      )
      .join('');
  }

  /** QA-02: Escape dynamic feedbackTitle and feedbackMessage to prevent DOM XSS */
  private showEvalBanner(res: EvaluationResult | null): void {
    const box = this.root.querySelector('#evalFeedbackBox');
    if (!box) return;
    if (!res) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    if (res.tier === 1) {
      box.className = 'rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-900';
    } else if (res.tier === 2) {
      box.className = 'rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-950';
    } else {
      box.className = 'rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-900';
    }
    box.innerHTML = `<div class="font-extrabold">${escapeHtml(res.feedbackTitle)}</div><div class="mt-0.5">${escapeHtml(res.feedbackMessage)}</div>`;
  }

  private startRun(stepMode: boolean): void {
    if (stepMode && this.lastEval && this.stepCursor < this.lastEval.steps.length) {
      this.playNextStep(true);
      return;
    }

    this.resetSimulation(true);
    const lines = this.collectCurrentLines();
    const res = evaluateLessonProgram(this.lesson, lines);
    this.lastEval = res;
    this.stepCursor = 0;

    if (this.stage === 3 && res.tier <= 2) {
      this.earnMilestone(3, 'syntax', 'Cú pháp Python chuẩn xác');
    }

    if (res.steps.length === 0) {
      this.fsm = 'ERROR_PANIC';
      this.hudStatusText = res.errorCode || 'Lỗi';
      this.audio.playError();
      this.showEvalBanner(res);
      this.syncControlsAndHud();
      return;
    }

    this.fsm = stepMode ? 'STEP_SCAN' : 'RUNNING';
    this.syncControlsAndHud();
    this.playNextStep(stepMode);
  }

  private playNextStep(stepMode: boolean): void {
    if (!this.lastEval) return;
    if (this.stepCursor >= this.lastEval.steps.length) {
      this.finishEvaluation();
      return;
    }

    const st = this.lastEval.steps[this.stepCursor++];
    this.activeLineIdx = st.lineIdx;
    this.hudVarsText = st.varsSnapshot;
    this.hudOutputText = st.outputText;
    this.hudStatusText = st.conditionText;
    this.hudIterCount = st.step;
    this.traceRows.push(st);
    this.syncTraceTable();
    this.syncControlsAndHud();
    if (this.stage === 1) this.renderStage1();
    if (this.stage === 2) this.renderStage2();

    if (st.isInfinite) {
      this.enterInfinitePanic();
      return;
    }

    this.act.trigger(st.step * 77 + this.lesson.id);
    this.audio.playTone(430 + st.step * 45, 0.08, 'sine', 0.06);

    const rect = this.canvas?.getBoundingClientRect();
    const cw = rect ? rect.width : 540;
    const ch = rect ? rect.height : 270;
    const muzzleX = cw * 0.25;
    const muzzleY = ch * 0.64;
    const tankX = cw * 0.82;
    const tankY = ch * 0.56;

    this.vfx.spawnProjectile(
      this.lesson.trajectory,
      st.crateType || this.lesson.crateType,
      muzzleX,
      muzzleY,
      tankX,
      tankY,
      st.crateValue,
      this.lesson.zone,
      this.speed === 2 ? 0.26 : 0.44,
      () => {
        this.targetTankRatio = st.progressRatio;
        this.tankDisplayText = st.crateValue.slice(0, 7);
        this.vfx.spawnFloatText(tankX, tankY - 46, st.crateValue, '#6EE7B7');
      }
    );

    if (!stepMode) {
      const delay = this.speed === 2 ? 340 : 660;
      this.simTimer = window.setTimeout(() => this.playNextStep(false), delay);
    }
  }

  private enterInfinitePanic(): void {
    this.clearSimTimers();
    this.fsm = 'INFINITE_PANIC';
    this.audio.playError();
    this.showEvalBanner(this.lastEval);
    this.syncControlsAndHud();

    let tickSeed = 1;
    this.panicInterval = window.setInterval(() => {
      this.hudIterCount += 1;
      this.syncControlsAndHud();
      this.audio.playAlarmTick();
      if (!this.motion.isReduced()) {
        const rect = this.canvas?.getBoundingClientRect();
        const cw = rect ? rect.width : 540;
        const ch = rect ? rect.height : 270;
        this.vfx.spawnPanicSmoke(cw * 0.19, ch * 0.46, tickSeed++);
      }
    }, 240);
  }

  private handleEmergencyStop(): void {
    if (this.fsm !== 'INFINITE_PANIC') return;
    this.clearSimTimers();
    this.fsm = 'THINKING';
    this.hudStatusText = 'Đã ngắt (Ctrl+C)';
    this.audio.playClick();
    this.syncControlsAndHud();
    this.earnMilestone(this.stage, 'ctrl_c', 'Xử lý kịp thời vòng lặp vô hạn!');
  }

  private finishEvaluation(): void {
    if (!this.lastEval) return;
    this.showEvalBanner(this.lastEval);

    if (this.lastEval.tier === 1 && this.lastEval.passed) {
      this.fsm = 'STAGE_VICTORY';
      this.vfx.setAura(true, this.lesson.zone);
      this.audio.playVictory();
      this.earnMilestone(this.stage, 'm1', 'Logic thuật toán chuẩn');
      this.earnMilestone(this.stage, 'm2', 'Vận hành an toàn');
      this.earnMilestone(this.stage, 'm3', `Đạt mục tiêu ${this.lesson.shortTitle}!`);
      this.syncControlsAndHud();
      this.simTimer = window.setTimeout(() => this.openRatingModal(), 680);
    } else if (this.lastEval.tier === 2) {
      this.fsm = 'THINKING';
      this.audio.playTone(320, 0.14, 'triangle', 0.06);
      this.syncControlsAndHud();
    } else {
      this.fsm = 'ERROR_PANIC';
      this.audio.playError();
      this.syncControlsAndHud();
    }
  }

  private openRatingModal(): void {
    const earned = this.earnedMilestones[this.stage].size;
    const titleEl = this.root.querySelector('#ratingModalTitle');
    const descEl = this.root.querySelector('#ratingDesc');
    const starsEl = this.root.querySelector('#ratingStarsBig');
    const nextBtn = this.root.querySelector('#btnAdvanceStage');

    if (titleEl) {
      titleEl.textContent =
        this.stage === 3 ? `Hoàn tất ${this.lesson.shortTitle}!` : `Hoàn thành Chặng ${this.stage}!`;
    }
    if (starsEl) {
      starsEl.innerHTML = [1, 2, 3]
        .map((i) => `<span class="scale-150">${i <= earned ? ICONS.starFilled : ICONS.starEmpty}</span>`)
        .join('');
    }
    if (descEl) {
      descEl.textContent =
        this.stage === 3
          ? `Xuất sắc! Bạn đã mở khóa trạm kế tiếp trên Bản đồ Nhà Máy 2.5D.`
          : `Bạn đạt ${earned}/3 ★ ở Chặng ${this.stage}. Chuyển sang Chặng ${this.stage + 1} ngay?`;
    }
    if (nextBtn) {
      nextBtn.textContent = this.stage < 3 ? `Sang Chặng ${this.stage + 1}` : 'Về Bản đồ 2.5D';
    }
    this.toggleModal('#ratingModal', true);
  }

  private mapFsmToPose(): PyBotPose {
    switch (this.fsm) {
      case 'THINKING':
        return 'thinking';
      case 'RUNNING':
        return 'working';
      case 'STEP_SCAN':
        return 'step';
      case 'INFINITE_PANIC':
      case 'ERROR_PANIC':
        return 'panic';
      case 'STAGE_VICTORY':
        return 'happy';
      default:
        return 'idle';
    }
  }

  private startLoop(): void {
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const t = (now - this.startTime) / 1000;
      this.renderFactoryCanvas(t, dt, now);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  /** QA-03: Renders 100% real Runtime Assets from public/assets/factory/ on Canvas (L01) */
  private renderFactoryCanvas(t: number, dt: number, now: number): void {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const reduced = this.motion.isReduced();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width);
    const h = Math.max(180, rect.height);
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }

    const actKin = this.act.update(dt, reduced);
    this.vfx.update(dt, reduced);
    this.tankRatio += (this.targetTankRatio - this.tankRatio) * (reduced ? 1 : Math.min(1, dt * 8));

    if (!reduced) {
      if (this.fsm === 'INFINITE_PANIC') this.beltPhase += dt * 420;
      else if (this.fsm === 'RUNNING') this.beltPhase += dt * (this.speed === 2 ? 180 : 95);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.translate(actKin.shakeX, actKin.shakeY);
    ctx.clearRect(0, 0, w, h);

    // Blueprint grid background
    ctx.fillStyle = '#0B1220';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 42) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
    for (let gy = 0; gy < h; gy += 42) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

    const floorY = h * 0.87;
    ctx.fillStyle = '#070C17';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();

    // 1. Dispenser Nozzle Sprite (factory_nozzle.svg)
    const nozzleImg = this.assets.images['factory_nozzle'];
    if (nozzleImg) {
      ctx.drawImage(nozzleImg, w * 0.30, 0, w * 0.14, h * 0.24);
    }

    // 2. Pressure Gauge Sprite (factory_gauge.svg)
    const gaugeImg = this.assets.images['factory_gauge'];
    if (gaugeImg) {
      ctx.drawImage(gaugeImg, w * 0.77, h * 0.04, h * 0.25, h * 0.25);
    }

    // 3. Sensor Gate Sprite for Branching / Condition lessons (factory_gate.svg)
    const gateImg = this.assets.images['factory_gate'];
    if (gateImg && (this.lesson.id === 19 || this.lesson.id === 24)) {
      ctx.drawImage(gateImg, w * 0.45, h * 0.25, w * 0.16, h * 0.32);
    }

    // 4. Conveyor Belt Sprite (factory_belt.svg) + animated moving tread dashes
    const beltX = w * 0.29;
    const beltY = h * 0.69;
    const beltW = w * 0.44;
    const beltH = h * 0.15;
    const beltImg = this.assets.images['factory_belt'];
    if (beltImg) {
      ctx.drawImage(beltImg, beltX, beltY, beltW, beltH);
    }
    ctx.save();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -this.beltPhase;
    ctx.beginPath();
    ctx.moveTo(beltX + beltW * 0.08, beltY + beltH * 0.23);
    ctx.lineTo(beltX + beltW * 0.92, beltY + beltH * 0.23);
    ctx.stroke();
    ctx.restore();

    // 5. Battery Accumulator Tank Sprite (factory_tank.svg) + live liquid level & value readout
    const tankX = w * 0.74;
    const tankY = h * 0.32;
    const tankW = w * 0.20;
    const tankH = floorY - tankY - 2;
    const zoneColor = ZONE_META[this.lesson.zone].color;
    const tankImg = this.assets.images['factory_tank'];
    if (tankImg) {
      ctx.drawImage(tankImg, tankX, tankY, tankW, tankH);
    }

    // Dynamic liquid level overlay inside tank glass cavity
    const innerX = tankX + tankW * 0.21;
    const innerW = tankW * 0.58;
    const innerBottom = tankY + tankH * 0.92;
    const innerMaxH = tankH * 0.66;
    const fillH = Math.max(0, Math.min(innerMaxH, innerMaxH * this.tankRatio));
    if (fillH > 1) {
      ctx.fillStyle = this.fsm === 'INFINITE_PANIC' ? '#EF4444' : zoneColor;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(innerX, innerBottom - fillH, innerW, fillH, 5);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // High-contrast value badge inside tank
    ctx.fillStyle = 'rgba(11, 18, 32, 0.82)';
    ctx.beginPath();
    ctx.roundRect(innerX + 2, tankY + tankH * 0.48, innerW - 4, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 13px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.tankDisplayText, tankX + tankW / 2, tankY + tankH * 0.48 + 15);

    // 6. Emergency Stop Sprite Indicator during Infinite Loop Panic (factory_stop.svg)
    const stopImg = this.assets.images['factory_stop'];
    if (stopImg && this.fsm === 'INFINITE_PANIC') {
      ctx.drawImage(stopImg, w * 0.41, h * 0.12, w * 0.22, h * 0.22);
    }

    // Back VFX Layer -> PyBot-10 Rig -> Front VFX Layer (with real crate sprites)
    const botX = w * 0.16;
    const botScale = Math.min(w / 520, h / 255) * 1.05;
    const pose = this.mapFsmToPose();

    this.vfx.drawBack(ctx, botX, floorY - 2, reduced);
    drawPyBot10Rig(ctx, botX, floorY - 2, botScale, {
      pose,
      timeSec: t,
      nowMs: now,
      facing: 1,
      reducedMotion: reduced,
      blink: this.blink,
      act: actKin,
    });
    this.vfx.drawFront(ctx, botX, floorY - 56 * botScale, reduced, this.assets.images);

    ctx.restore();
  }

  public destroy(): void {
    this.clearSimTimers();
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    window.cancelAnimationFrame(this.rafId);
    document.removeEventListener('click', this.handleDocClick);
    document.removeEventListener('keydown', this.handleGlobalKeydown);
    this.vfx.clear();
    this.act.reset();
    this.blink.reset();
  }
}
