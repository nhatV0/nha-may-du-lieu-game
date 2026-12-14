import './styles/main.css';
import { preloadRuntimeAssets, type LoadedAssetCache } from './config/assets';
import { AudioEngine } from './core/audioEngine';
import { ReducedMotionController } from './core/reducedMotion';
import { loadSaveData, persistSaveData, resetSaveData } from './core/saveManager';
import type { GameScreen, SaveDataV1 } from './core/types';
import { getLessonById } from './data/lessons';
import { escapeHtml } from './engine/syntaxHighlight';
import { LessonView } from './ui/lessonView';
import { WorldMapView } from './ui/worldMapView';

class DataFactoryApp {
  private root: HTMLElement;
  private save: SaveDataV1;
  private audio = new AudioEngine();
  private motion: ReducedMotionController;
  private assets: LoadedAssetCache = { images: {}, failed: [] };

  private screen: GameScreen = 'LOADING';
  private activeLessonId = 16;
  private activeView: { destroy: () => void } | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.save = loadSaveData();
    this.audio.setEnabled(this.save.soundEnabled);
    this.motion = new ReducedMotionController(this.save.reducedMotionOverride);
    void this.boot();
  }

  private async boot(): Promise<void> {
    this.screen = 'LOADING';
    this.renderLoading(0, 13);
    try {
      this.assets = await preloadRuntimeAssets((loaded, total) => {
        this.renderLoading(loaded, total);
      });
      if (!this.assets.images['worldMap25d']) {
        this.renderError('Không tải được tài nguyên Bản đồ 2.5D (public/assets/bg/world_map_25d.webp). Hãy chạy ứng dụng qua server Vite (npm run dev).');
        return;
      }
      this.openWorldMap();
    } catch {
      this.renderError('Đã xảy ra sự cố khi khởi tạo tài nguyên Nhà Máy Dữ Liệu.');
    }
  }

  private renderLoading(loaded: number, total: number): void {
    const pct = Math.round((loaded / Math.max(1, total)) * 100);
    this.root.innerHTML = `
      <div class="grid min-h-[100dvh] place-items-center bg-[#0B1220] p-6 text-center">
        <div class="w-full max-w-sm rounded-2xl border border-[#2A3A52] bg-[#111C30] p-6 shadow-2xl">
          <h1 class="text-base font-extrabold text-white">Đang khởi động Nhà Máy Dữ Liệu...</h1>
          <p class="mt-1 text-xs text-slate-400">Nạp tài nguyên đồ họa 2.5D & linh vật PyBot-10 (${loaded}/${total})</p>
          <div class="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div class="h-full rounded-full bg-sky-400 transition-all" style="width:${pct}%"></div>
          </div>
        </div>
      </div>
    `;
  }

  private renderError(message: string): void {
    this.screen = 'ERROR';
    this.root.innerHTML = `
      <div class="grid min-h-[100dvh] place-items-center bg-[#0B1220] p-6 text-center">
        <div class="w-full max-w-md rounded-2xl border border-rose-500/50 bg-[#111C30] p-6 shadow-2xl">
          <h1 class="text-base font-extrabold text-rose-300">Không thể tải tài nguyên</h1>
          <p class="mt-2 text-xs leading-relaxed text-slate-300">${escapeHtml(message)}</p>
          <button id="btnRetryBoot" type="button" class="mt-4 min-h-[44px] rounded-xl bg-sky-500 px-5 text-xs font-extrabold text-slate-950 hover:bg-sky-400">Thử tải lại</button>
        </div>
      </div>
    `;
    this.root.querySelector('#btnRetryBoot')?.addEventListener('click', () => void this.boot());
  }

  private teardownActiveView(): void {
    if (this.activeView) {
      this.activeView.destroy();
      this.activeView = null;
    }
  }

  private openWorldMap(): void {
    this.teardownActiveView();
    this.screen = 'WORLD_MAP';
    this.activeView = new WorldMapView(this.root, this.save, this.assets, this.audio, this.motion, {
      onOpenLesson: (lessonId) => this.openLesson(lessonId),
      onResetSave: () => {
        this.save = resetSaveData();
        this.openWorldMap();
      },
      onToggleTeacher: (val) => {
        this.save.teacherMode = val;
        persistSaveData(this.save);
        this.openWorldMap();
      },
      onToggleSound: () => {
        this.save.soundEnabled = !this.save.soundEnabled;
        this.audio.setEnabled(this.save.soundEnabled);
        persistSaveData(this.save);
        this.openWorldMap();
      },
      onToggleReducedMotion: () => {
        this.save.reducedMotionOverride = !this.save.reducedMotionOverride;
        this.motion.setManualOverride(this.save.reducedMotionOverride);
        persistSaveData(this.save);
        this.openWorldMap();
      },
    });
  }

  private openLesson(lessonId: number): void {
    this.teardownActiveView();
    this.screen = 'LESSON';
    this.activeLessonId = lessonId;
    const lesson = getLessonById(lessonId);
    this.activeView = new LessonView(this.root, lesson, this.save, this.assets, this.audio, this.motion, {
      onBackToMap: () => this.openWorldMap(),
      onToggleSound: () => {
        this.save.soundEnabled = !this.save.soundEnabled;
        this.audio.setEnabled(this.save.soundEnabled);
        persistSaveData(this.save);
        this.openLesson(this.activeLessonId);
      },
      onToggleReducedMotion: () => {
        this.save.reducedMotionOverride = !this.save.reducedMotionOverride;
        this.motion.setManualOverride(this.save.reducedMotionOverride);
        persistSaveData(this.save);
        this.openLesson(this.activeLessonId);
      },
    });
  }

  public destroy(): void {
    this.teardownActiveView();
    this.audio.destroy();
    this.motion.destroy();
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  const app = new DataFactoryApp(appRoot);
  window.addEventListener('beforeunload', () => app.destroy());
}
