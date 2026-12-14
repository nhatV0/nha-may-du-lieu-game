import type { LoadedAssetCache } from '../config/assets';
import type { AudioEngine } from '../core/audioEngine';
import type { ReducedMotionController } from '../core/reducedMotion';
import {
  MAX_TOTAL_STARS,
  getLessonStars,
  getMapPadStars,
  getTotalStars,
  getZoneBadgeStatus,
  isLessonUnlocked,
  persistSaveData,
} from '../core/saveManager';
import type { LessonSpec, PyBotPose, SaveDataV1 } from '../core/types';
import { LESSONS, getLessonById } from '../data/lessons';
import { BELT_WAYPOINTS, BONUS_PADS, MAP_BOT_SCALE, ZONE_META } from '../data/mapNodes';
import { NaturalBlinkController, drawPyBot10Rig } from '../engine/pybotRig';
import { Vfx2dJuiceEngine } from '../engine/vfx2dJuice';
import { ICONS } from './icons';

export interface WorldMapCallbacks {
  onOpenLesson: (lessonId: number) => void;
  onResetSave: () => void;
  onToggleTeacher: (val: boolean) => void;
  onToggleSound: () => void;
  onToggleReducedMotion: () => void;
}

export class WorldMapView {
  private root: HTMLElement;
  private save: SaveDataV1;
  private assets: LoadedAssetCache;
  private audio: AudioEngine;
  private motion: ReducedMotionController;
  private cb: WorldMapCallbacks;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private startTime = performance.now();
  private lastFrame = performance.now();
  private blink = new NaturalBlinkController();
  private vfx = new Vfx2dJuiceEngine();

  private selectedId: number;
  private walker = { wpFloat: 0, targetWp: 0, facing: 1 as 1 | -1, pose: 'idle' as PyBotPose };
  private hoveredId: number | null = null;

  constructor(
    root: HTMLElement,
    save: SaveDataV1,
    assets: LoadedAssetCache,
    audio: AudioEngine,
    motion: ReducedMotionController,
    cb: WorldMapCallbacks
  ) {
    this.root = root;
    this.save = save;
    this.assets = assets;
    this.audio = audio;
    this.motion = motion;
    this.cb = cb;

    this.selectedId = save.currentLessonId || 16;
    const initialLesson = getLessonById(this.selectedId);
    this.walker.wpFloat = initialLesson.wp;
    this.walker.targetWp = initialLesson.wp;

    this.renderShell();
    this.bindEvents();
    this.syncSidebar();
    this.startLoop();
  }

  private renderShell(): void {
    const totalStars = getTotalStars(this.save);
    const badges = getZoneBadgeStatus(this.save);
    const reduced = this.motion.isReduced();

    this.root.innerHTML = `
      <div class="mx-auto flex min-h-[100dvh] max-w-[1440px] flex-col gap-3 p-3 md:p-4">
        <header class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3A52] bg-[#111C30] px-3.5 py-2.5 shadow-lg">
          <div class="flex min-w-0 items-center gap-3">
            <div class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 shadow-md">
              ${ICONS.logo}
            </div>
            <div class="min-w-0">
              <h1 class="truncate text-base font-extrabold tracking-tight text-slate-50">Nhà Máy Dữ Liệu — Bản Đồ 2.5D</h1>
              <p class="truncate text-xs font-medium text-slate-400">Tin học 10 · Chủ đề F (Bài 16–28) · Học Python qua 3 chặng</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-amber-400/40 bg-[#162236] px-3.5 text-sm font-extrabold text-amber-300" id="mapTotalStars">
              ${ICONS.starFilled}
              <span>${totalStars} / ${MAX_TOTAL_STARS}</span>
            </div>

            <button id="btnMapTeacher" type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95 ${
                this.save.teacherMode
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#2A3A52] bg-[#162236] text-slate-200 hover:bg-[#1E2E4A]'
              }"
              title="Bật Chế độ Giáo viên để mở khóa tự do cả 13 bài">
              ${ICONS.teacher}
              <span>Giáo viên</span>
            </button>

            <button id="btnMapReduced" type="button"
              class="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95 ${
                reduced
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-[#2A3A52] bg-[#162236] text-slate-200 hover:bg-[#1E2E4A]'
              }"
              aria-label="Giảm chuyển động"
              title="Giảm chuyển động (prefers-reduced-motion)">
              ${ICONS.motion}
            </button>

            <button id="btnMapSound" type="button"
              class="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2A3A52] bg-[#162236] text-slate-100 transition hover:bg-[#1E2E4A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95"
              aria-label="Bật hoặc tắt âm thanh"
              title="Bật/Tắt âm thanh">
              ${this.audio.isEnabled() ? ICONS.soundOn : ICONS.soundOff}
            </button>

            <button id="btnMapReset" type="button"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 active:scale-95"
              title="Xóa tiến độ để chơi lại từ Bài 16">
              ${ICONS.reset}
              <span class="hidden sm:inline">Chơi lại</span>
            </button>
          </div>
        </header>

        <main class="grid flex-1 grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_350px]">
          <section class="overflow-hidden rounded-2xl border border-[#2A3A52] bg-[#111C30] shadow-xl">
            <div class="relative aspect-video w-full bg-[#070D18]">
              <canvas id="worldMapCanvas" class="block h-full w-full touch-manipulation"></canvas>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[#2A3A52] bg-[#0D1626] px-3.5 py-2.5 text-xs">
              <div class="flex flex-wrap gap-2">
                ${([1, 2, 3, 4, 5] as const)
                  .map(
                    (z) => `
                  <span class="inline-flex items-center gap-1.5 rounded-full border border-[#2A3A52] bg-[#162236] px-2.5 py-1 font-semibold text-slate-200">
                    <span class="h-2.5 w-2.5 rounded-full" style="background:${ZONE_META[z].color}"></span>
                    ${ZONE_META[z].title}
                  </span>`
                  )
                  .join('')}
              </div>
            </div>
          </section>

          <aside class="flex flex-col gap-3 rounded-2xl border border-[#2A3A52] bg-[#111C30] p-3.5 shadow-xl">
            <div id="stationCard" class="flex flex-col gap-3 rounded-xl border border-[#32496E] bg-gradient-to-b from-[#16233A] to-[#10192B] p-3.5"></div>

            <div class="rounded-xl border border-[#2A3A52] bg-[#162236] p-3">
              <div class="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Huy hiệu Kỹ sư Phân khu (≥ 7/9 ★ mỗi bài)</div>
              <div class="grid grid-cols-2 gap-1.5">
                ${([1, 2, 3, 4] as const)
                  .map(
                    (z) => `
                  <div class="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                    badges[z]
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                      : 'border-[#2A3A52] bg-[#0D1626] text-slate-400'
                  }">
                    ${ICONS.badge}
                    <span>${ZONE_META[z].name}</span>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="rounded-xl border border-[#2A3A52] bg-[#162236] p-3">
              <div class="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Chọn nhanh Trạm (Bài 16–30)</div>
              <div id="mapStationGrid" class="grid grid-cols-3 gap-1.5"></div>
            </div>
          </aside>
        </main>
      </div>
    `;

    this.canvas = this.root.querySelector<HTMLCanvasElement>('#worldMapCanvas');
    this.ctx = this.canvas?.getContext('2d') || null;
  }

  private bindEvents(): void {
    this.root.querySelector('#btnMapTeacher')?.addEventListener('click', () => {
      this.audio.playClick();
      this.cb.onToggleTeacher(!this.save.teacherMode);
    });

    this.root.querySelector('#btnMapSound')?.addEventListener('click', () => {
      this.cb.onToggleSound();
    });

    this.root.querySelector('#btnMapReduced')?.addEventListener('click', () => {
      this.audio.playClick();
      this.cb.onToggleReducedMotion();
    });

    this.root.querySelector('#btnMapReset')?.addEventListener('click', () => {
      if (window.confirm('Đặt lại toàn bộ tiến độ sao về 0 và quay về Bài 16?')) {
        this.audio.playClick();
        this.cb.onResetSave();
      }
    });

    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', this.handlePointerDown);
      this.canvas.addEventListener('pointermove', this.handlePointerMove);
    }
  }

  private getCanvasPct(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    };
  }

  private hitTestStation(xPct: number, yPct: number): LessonSpec | null {
    let best: LessonSpec | null = null;
    let bestDist = 4.2;
    for (const l of LESSONS) {
      const wp = BELT_WAYPOINTS[l.wp];
      const dx = wp.xPct - xPct;
      const dy = (wp.yPct - yPct) * (9 / 16);
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = l;
      }
    }
    return best;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    const pos = this.getCanvasPct(e);
    const hit = this.hitTestStation(pos.x, pos.y);
    if (!hit) return;
    this.audio.playClick();
    this.selectStation(hit.id);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const pos = this.getCanvasPct(e);
    const hit = this.hitTestStation(pos.x, pos.y);
    this.hoveredId = hit ? hit.id : null;
    if (this.canvas) {
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    }
  };

  private selectStation(id: number): void {
    this.selectedId = id;
    const lesson = getLessonById(id);
    if (isLessonUnlocked(this.save, lesson.id, lesson.soon)) {
      this.walker.targetWp = lesson.wp;
      this.save.currentLessonId = lesson.id;
      persistSaveData(this.save);
      if (this.motion.isReduced()) {
        this.walker.wpFloat = lesson.wp;
      }
    }
    this.syncSidebar();
  }

  private syncSidebar(): void {
    const lesson = getLessonById(this.selectedId);
    const zone = ZONE_META[lesson.zone];
    const unlocked = isLessonUnlocked(this.save, lesson.id, lesson.soon);
    const stars9 = getLessonStars(this.save, lesson.id);
    const tuple = this.save.stageStars[lesson.id] || [0, 0, 0];

    const card = this.root.querySelector('#stationCard');
    if (card) {
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-extrabold"
              style="background:${zone.bgBadge};color:${zone.textBadge}">${zone.name}</span>
            <h2 class="mt-1.5 text-base font-extrabold leading-snug text-white">${lesson.fullTitle}</h2>
          </div>
        </div>
        <p class="text-xs font-semibold text-sky-300">${lesson.subtitle}</p>
        <p class="text-xs leading-relaxed text-slate-300">${lesson.mechanicSummary}</p>

        ${
          lesson.soon
            ? `<div class="rounded-lg border border-slate-600/70 bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-300">
                 Trạm Bảo trì đang thi công — chừa sẵn mở rộng cho Bài 29–30.
               </div>`
            : `<div class="grid grid-cols-3 gap-1.5 text-center text-[11px] font-bold">
                 <div class="rounded-lg border border-[#2A3A52] bg-[#0D1626] p-1.5">
                   <div class="text-slate-400">Chặng 1</div>
                   <div class="mt-0.5 text-amber-300">${tuple[0]}/3 ★</div>
                 </div>
                 <div class="rounded-lg border border-[#2A3A52] bg-[#0D1626] p-1.5">
                   <div class="text-slate-400">Chặng 2</div>
                   <div class="mt-0.5 text-amber-300">${tuple[1]}/3 ★</div>
                 </div>
                 <div class="rounded-lg border border-[#2A3A52] bg-[#0D1626] p-1.5">
                   <div class="text-slate-400">Chặng 3</div>
                   <div class="mt-0.5 text-amber-300">${tuple[2]}/3 ★</div>
                 </div>
               </div>
               <div class="flex items-center justify-between text-xs font-bold text-amber-300">
                 <span>Thành tích bài này: ${stars9} / 9 ★</span>
                 <span class="text-slate-400">${unlocked ? 'Sẵn sàng' : 'Cần ≥1★ bài trước'}</span>
               </div>`
        }

        <button id="btnLaunchLesson" type="button" ${!unlocked || lesson.soon ? 'disabled' : ''}
          class="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${
            unlocked && !lesson.soon
              ? 'bg-gradient-to-b from-amber-400 to-amber-500 text-slate-950 shadow-lg hover:brightness-105'
              : 'border border-slate-700 bg-slate-800 text-slate-400'
          }">
          ${unlocked && !lesson.soon ? `${ICONS.play}<span>Vào Trạm ${lesson.shortTitle}</span>` : `${ICONS.lock}<span>${lesson.soon ? 'Sắp mở khóa' : 'Chưa mở khóa'}</span>`}
        </button>
      `;

      card.querySelector('#btnLaunchLesson')?.addEventListener('click', () => {
        if (unlocked && !lesson.soon) {
          this.audio.playStar();
          this.cb.onOpenLesson(lesson.id);
        }
      });
    }

    const grid = this.root.querySelector('#mapStationGrid');
    if (grid) {
      grid.innerHTML = LESSONS.map((l) => {
        const unl = isLessonUnlocked(this.save, l.id, l.soon);
        const st9 = getLessonStars(this.save, l.id);
        const active = l.id === this.selectedId;
        return `<button type="button" data-pick-lesson="${l.id}"
          class="flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-1.5 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-95 ${
            active
              ? 'border-sky-400 bg-sky-500/20 text-white'
              : unl
              ? 'border-[#2A3A52] bg-[#0D1626] text-slate-200 hover:border-slate-500'
              : 'border-[#1E293B] bg-[#0B1220] text-slate-500'
          }">
          <span>Bài ${l.id}</span>
          <span class="text-[10px] ${l.soon ? 'text-slate-500' : 'text-amber-300'}">${l.soon ? 'Chờ' : `${st9}/9★`}</span>
        </button>`;
      }).join('');

      grid.querySelectorAll<HTMLButtonElement>('[data-pick-lesson]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.audio.playClick();
          this.selectStation(Number(btn.dataset.pickLesson));
        });
      });
    }
  }

  private drawVectorPadlock(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -3.2, 3.3, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#64748B';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-5, -2.5, 10, 7.5, 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawMapStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, filled: boolean): void {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a1 = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const a2 = a1 + Math.PI / 5;
      const x1 = cx + Math.cos(a1) * r;
      const y1 = cy + Math.sin(a1) * r;
      const x2 = cx + Math.cos(a2) * (r * 0.45);
      const y2 = cy + Math.sin(a2) * (r * 0.45);
      if (i === 0) ctx.moveTo(x1, y1);
      else ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.closePath();
    ctx.fillStyle = filled ? '#FACC15' : 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.strokeStyle = filled ? '#92400E' : '#475569';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  private startLoop(): void {
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const t = (now - this.startTime) / 1000;
      this.renderCanvas(t, dt, now);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private renderCanvas(t: number, dt: number, now: number): void {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const reduced = this.motion.isReduced();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, rect.width);
    const h = Math.max(180, rect.height);
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Layer z0: REAL 2.5D Isometric Map Runtime Asset (L01)
    const bgImg = this.assets.images['worldMap25d'];
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
    }

    // Layer z10: Energy Stream along unlocked belt waypoints (Additive Glow, zero shadowBlur)
    const highestUnlockedWp = LESSONS.reduce(
      (mx, l) => (isLessonUnlocked(this.save, l.id, l.soon) ? Math.max(mx, l.wp) : mx),
      0
    );

    if (highestUnlockedWp > 0) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= highestUnlockedWp; i++) {
        const wp = BELT_WAYPOINTS[i];
        const px = (wp.xPct / 100) * w;
        const py = (wp.yPct / 100) * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#7DD3FC';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 10]);
      if (!reduced) ctx.lineDashOffset = -t * 36;
      ctx.stroke();
      ctx.restore();
    }

    // Bonus zone pads
    const padScale = Math.max(0.68, Math.min(1.14, w / 960));
    for (const bp of BONUS_PADS) {
      const wp = BELT_WAYPOINTS[bp.wp];
      const px = (wp.xPct / 100) * w;
      const py = (wp.yPct / 100) * h;
      const zc = ZONE_META[bp.zone];
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(px, py, 12 * padScale, 7.5 * padScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.fill();
      ctx.strokeStyle = zc.color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      this.drawMapStar(ctx, px, py, 4.5 * padScale, getZoneBadgeStatus(this.save)[bp.zone as 1 | 2 | 3]);
      ctx.restore();
    }

    // Layer z20: 15 Station Pads (Bài 16..30)
    for (const l of LESSONS) {
      const wp = BELT_WAYPOINTS[l.wp];
      const px = (wp.xPct / 100) * w;
      const py = (wp.yPct / 100) * h;
      const unlocked = isLessonUnlocked(this.save, l.id, l.soon);
      const padStars = getMapPadStars(this.save, l.id);
      const isSel = l.id === this.selectedId;
      const isHov = l.id === this.hoveredId;
      const zc = ZONE_META[l.zone];

      ctx.save();
      if (isSel || isHov) {
        const pulse = reduced ? 1 : 1 + Math.sin(t * 5) * 0.08;
        ctx.beginPath();
        ctx.ellipse(px, py, 25 * padScale * pulse, 15 * padScale * pulse, 0, 0, Math.PI * 2);
        ctx.strokeStyle = isSel ? '#FACC15' : '#7DD3FC';
        ctx.lineWidth = isSel ? 3 : 2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.ellipse(px, py, 19 * padScale, 11.5 * padScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = l.soon
        ? 'rgba(30, 41, 59, 0.85)'
        : unlocked
        ? 'rgba(15, 23, 42, 0.92)'
        : 'rgba(15, 23, 42, 0.78)';
      ctx.fill();
      ctx.lineWidth = isSel ? 2.6 : 2.1;
      ctx.strokeStyle = l.soon ? '#64748B' : unlocked ? zc.color : '#475569';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (l.soon) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = `800 ${Math.round(10 * padScale)}px "JetBrains Mono", monospace`;
        ctx.fillText(String(l.id), px, py);
      } else if (!unlocked) {
        this.drawVectorPadlock(ctx, px, py + 0.5, padScale * 0.92);
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `900 ${Math.round(12 * padScale)}px "JetBrains Mono", monospace`;
        ctx.fillText(String(l.id), px, py + 0.5);
      }

      if (!l.soon && (unlocked || padStars > 0)) {
        const sr = 5.2 * padScale;
        this.drawMapStar(ctx, px - 12 * padScale, py + 14 * padScale, sr, padStars >= 1);
        this.drawMapStar(ctx, px, py + 17 * padScale, sr * 1.15, padStars >= 2);
        this.drawMapStar(ctx, px + 12 * padScale, py + 14 * padScale, sr, padStars >= 3);
      }
      ctx.restore();
    }

    // Layer z25..z38: PyBot-10 Walker on 2.5D Belt + Back/Front Aura Sandwich
    const diff = this.walker.targetWp - this.walker.wpFloat;
    if (!reduced && Math.abs(diff) > 0.03) {
      this.walker.wpFloat += Math.sign(diff) * Math.min(Math.abs(diff), dt * 5.2);
      this.walker.pose = 'working';
    } else {
      this.walker.wpFloat = this.walker.targetWp;
      this.walker.pose = 'idle';
    }

    const idx = Math.min(BELT_WAYPOINTS.length - 2, Math.max(0, Math.floor(this.walker.wpFloat)));
    const frac = Math.max(0, Math.min(1, this.walker.wpFloat - idx));
    const p1 = BELT_WAYPOINTS[idx];
    const p2 = BELT_WAYPOINTS[idx + 1];
    const bx = ((p1.xPct + (p2.xPct - p1.xPct) * frac) / 100) * w;
    const by = ((p1.yPct + (p2.yPct - p1.yPct) * frac) / 100) * h;
    const dx = p2.xPct - p1.xPct;
    if (Math.abs(diff) > 0.03 && Math.abs(dx) > 0.2) {
      this.walker.facing = (diff > 0 ? dx : -dx) >= 0 ? 1 : -1;
    }

    const curLesson = getLessonById(this.selectedId);
    this.vfx.setAura(getLessonStars(this.save, curLesson.id) >= 7, curLesson.zone);
    this.vfx.update(dt, reduced);
    this.vfx.drawBack(ctx, bx, by - 2, reduced);

    drawPyBot10Rig(ctx, bx, by - 2, MAP_BOT_SCALE * padScale, {
      pose: this.walker.pose,
      timeSec: t,
      nowMs: now,
      facing: this.walker.facing,
      reducedMotion: reduced,
      blink: this.blink,
    });

    this.vfx.drawFront(ctx, bx, by - 30 * padScale, reduced);

    ctx.restore();
  }

  public destroy(): void {
    window.cancelAnimationFrame(this.rafId);
    if (this.canvas) {
      this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
      this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    }
    this.vfx.clear();
    this.blink.reset();
  }
}
