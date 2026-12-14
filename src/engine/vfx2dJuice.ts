import type { CrateDataType, TrajectoryType, ZoneId } from '../core/types';
import { ZONE_META } from '../data/mapNodes';

/** Deterministic seeded PRNG (Mulberry32) for reproducible VFX bursts */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ActKinematics {
  phase: 'IDLE' | 'WINDUP' | 'SNAP' | 'HITSTOP' | 'RECOVERY';
  bodyX: number;
  bodyY: number;
  bodyScaleX: number;
  bodyScaleY: number;
  bodyRot: number;
  armNearRot: number;
  hitFlash: number; // 0..1
  shakeX: number;
  shakeY: number;
}

/** L04 Reset Transform constant — zero leaked transforms in idle/recovery */
export const RESET_ACT_KINEMATICS: Readonly<ActKinematics> = Object.freeze({
  phase: 'IDLE',
  bodyX: 0,
  bodyY: 0,
  bodyScaleX: 1,
  bodyScaleY: 1,
  bodyRot: 0,
  armNearRot: 0,
  hitFlash: 0,
  shakeX: 0,
  shakeY: 0,
});

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/** 4-Phase Game Feel ActRunner: Windup (130ms) -> Snap (80ms) -> Hit-Stop (110ms) -> Recovery (220ms) */
export class ActRunner {
  private active = false;
  private elapsedMs = 0;
  private rng = createSeededRng(2026);
  private readonly windupMs = 130;
  private readonly snapMs = 80;
  private readonly hitStopMs = 110;
  private readonly recoveryMs = 220;

  public trigger(seed = 2026): void {
    this.active = true;
    this.elapsedMs = 0;
    this.rng = createSeededRng(seed);
  }

  public reset(): void {
    this.active = false;
    this.elapsedMs = 0;
  }

  public update(dtSeconds: number, reducedMotion: boolean): ActKinematics {
    if (!this.active || reducedMotion) {
      if (reducedMotion && this.active) {
        this.active = false;
      }
      return { ...RESET_ACT_KINEMATICS };
    }

    this.elapsedMs += dtSeconds * 1000;
    const t1 = this.windupMs;
    const t2 = t1 + this.snapMs;
    const t3 = t2 + this.hitStopMs;
    const t4 = t3 + this.recoveryMs;

    if (this.elapsedMs < t1) {
      const k = this.elapsedMs / this.windupMs;
      return {
        phase: 'WINDUP',
        bodyX: -3 * k,
        bodyY: 2 * k,
        bodyScaleX: 1 + 0.08 * k,
        bodyScaleY: 1 - 0.08 * k,
        bodyRot: -0.12 * k,
        armNearRot: -0.95 * k,
        hitFlash: 0,
        shakeX: 0,
        shakeY: 0,
      };
    }

    if (this.elapsedMs < t2) {
      const k = easeOutExpo((this.elapsedMs - t1) / this.snapMs);
      return {
        phase: 'SNAP',
        bodyX: -3 + 7 * k,
        bodyY: 2 - 4 * k,
        bodyScaleX: 1.08 - 0.14 * k,
        bodyScaleY: 0.92 + 0.15 * k,
        bodyRot: -0.12 + 0.22 * k,
        armNearRot: -0.95 + 1.45 * k,
        hitFlash: 0,
        shakeX: 0,
        shakeY: 0,
      };
    }

    if (this.elapsedMs < t3) {
      const k = (this.elapsedMs - t2) / this.hitStopMs;
      const amp = (1 - k) * 5.5;
      return {
        phase: 'HITSTOP',
        bodyX: 4,
        bodyY: -2,
        bodyScaleX: 0.96,
        bodyScaleY: 1.05,
        bodyRot: 0.1,
        armNearRot: 0.5,
        hitFlash: 1 - k,
        shakeX: (this.rng() - 0.5) * 2 * amp,
        shakeY: (this.rng() - 0.5) * 2 * amp,
      };
    }

    if (this.elapsedMs < t4) {
      const k = 1 - (this.elapsedMs - t3) / this.recoveryMs;
      return {
        phase: 'RECOVERY',
        bodyX: 4 * k,
        bodyY: -2 * k,
        bodyScaleX: 1 - 0.04 * k,
        bodyScaleY: 1 + 0.05 * k,
        bodyRot: 0.1 * k,
        armNearRot: 0.5 * k,
        hitFlash: 0,
        shakeX: 0,
        shakeY: 0,
      };
    }

    this.active = false;
    return { ...RESET_ACT_KINEMATICS };
  }
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  life: number;
  color: string;
  layer: 'back' | 'front';
  gravity: number;
}

interface Projectile {
  type: TrajectoryType;
  crateType: CrateDataType;
  x0: number;
  y0: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  angle: number;
  age: number;
  duration: number;
  label: string;
  palette: string[];
  hitEmitted: boolean;
  onHit?: () => void;
}

interface FloatBadge {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

/** 2D Smooth VFX Engine (Additive Glow with layered strokes — ZERO ctx.shadowBlur on particles) */
export class Vfx2dJuiceEngine {
  private particles: Particle[] = [];
  private projectiles: Projectile[] = [];
  private badges: FloatBadge[] = [];
  private auraEnabled = false;
  private auraZone: ZoneId = 2;
  private auraTime = 0;

  public setAura(enabled: boolean, zone: ZoneId): void {
    this.auraEnabled = enabled;
    this.auraZone = zone;
  }

  public spawnBurst(
    x: number,
    y: number,
    zone: ZoneId,
    count = 14,
    seed = 101,
    layer: 'back' | 'front' = 'front'
  ): void {
    const palette = ZONE_META[zone].palette;
    const rng = createSeededRng(seed);
    for (let i = 0; i < count; i++) {
      const ang = rng() * Math.PI * 2;
      const spd = 45 + rng() * 115;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        r: 2.2 + rng() * 3.2,
        age: 0,
        life: 0.36 + rng() * 0.34,
        color: palette[Math.floor(rng() * palette.length)],
        layer,
        gravity: 130,
      });
    }
  }

  public spawnPanicSmoke(x: number, y: number, seed: number): void {
    const rng = createSeededRng(seed);
    this.particles.push({
      x: x + (rng() - 0.5) * 32,
      y,
      vx: (rng() - 0.5) * 28,
      vy: -42 - rng() * 32,
      r: 5 + rng() * 5,
      age: 0,
      life: 0.72,
      color: rng() > 0.5 ? '#94A3B8' : '#CBD5E1',
      layer: 'back',
      gravity: -10,
    });
    this.particles.push({
      x: x + (rng() - 0.5) * 38,
      y: y + 10,
      vx: (rng() - 0.5) * 90,
      vy: -70 - rng() * 45,
      r: 2.8,
      age: 0,
      life: 0.32,
      color: '#FACC15',
      layer: 'front',
      gravity: 180,
    });
  }

  public spawnProjectile(
    type: TrajectoryType,
    crateType: CrateDataType,
    x0: number,
    y0: number,
    tx: number,
    ty: number,
    label: string,
    zone: ZoneId,
    durationSec = 0.48,
    onHit?: () => void
  ): void {
    this.projectiles.push({
      type,
      crateType,
      x0,
      y0,
      tx,
      ty,
      x: x0,
      y: y0,
      angle: Math.atan2(ty - y0, tx - x0),
      age: 0,
      duration: Math.max(0.18, durationSec),
      label,
      palette: ZONE_META[zone].palette,
      hitEmitted: false,
      onHit,
    });
  }

  public spawnFloatText(x: number, y: number, text: string, color: string): void {
    this.badges.push({ x, y, text, color, age: 0, life: 0.75 });
  }

  public update(dt: number, reducedMotion: boolean): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    if (reducedMotion) {
      for (const pr of this.projectiles) {
        if (!pr.hitEmitted) {
          pr.hitEmitted = true;
          pr.onHit?.();
        }
      }
      this.projectiles = [];
      this.particles = [];
      this.badges = [];
      return;
    }

    this.auraTime += safeDt;

    for (const p of this.particles) {
      p.age += safeDt;
      p.vy += p.gravity * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);

    for (const pr of this.projectiles) {
      pr.age += safeDt;
      const u = Math.min(1, pr.age / pr.duration);
      if (pr.type === 'linear' || pr.type === 'beam') {
        pr.x = pr.x0 + (pr.tx - pr.x0) * u;
        pr.y = pr.y0 + (pr.ty - pr.y0) * u;
        pr.angle = Math.atan2(pr.ty - pr.y0, pr.tx - pr.x0);
      } else if (pr.type === 'parabolic') {
        const arcH = 72;
        pr.x = pr.x0 + (pr.tx - pr.x0) * u;
        pr.y = pr.y0 + (pr.ty - pr.y0) * u - 4 * arcH * u * (1 - u);
        const dvx = pr.tx - pr.x0;
        const dvy = pr.ty - pr.y0 - 4 * arcH * (1 - 2 * u);
        pr.angle = Math.atan2(dvy, dvx);
      } else {
        const cx1 = pr.x0 + (pr.tx - pr.x0) * 0.35;
        const cy1 = pr.y0 - 68;
        const cx2 = pr.x0 + (pr.tx - pr.x0) * 0.65;
        const cy2 = pr.ty + 52;
        const inv = 1 - u;
        pr.x = inv ** 3 * pr.x0 + 3 * inv ** 2 * u * cx1 + 3 * inv * u ** 2 * cx2 + u ** 3 * pr.tx;
        pr.y = inv ** 3 * pr.y0 + 3 * inv ** 2 * u * cy1 + 3 * inv * u ** 2 * cy2 + u ** 3 * pr.ty;
        const dtx =
          3 * inv ** 2 * (cx1 - pr.x0) + 6 * inv * u * (cx2 - cx1) + 3 * u ** 2 * (pr.tx - cx2);
        const dty =
          3 * inv ** 2 * (cy1 - pr.y0) + 6 * inv * u * (cy2 - cy1) + 3 * u ** 2 * (pr.ty - cy2);
        pr.angle = Math.atan2(dty, dtx);
      }

      if (u >= 1 && !pr.hitEmitted) {
        pr.hitEmitted = true;
        pr.onHit?.();
        this.spawnBurst(pr.tx, pr.ty, this.auraZone, 12, Math.round(pr.x + pr.y), 'front');
      }
    }
    this.projectiles = this.projectiles.filter((pr) => pr.age < pr.duration + 0.08);

    for (const b of this.badges) {
      b.age += safeDt;
      b.y -= 36 * safeDt;
    }
    this.badges = this.badges.filter((b) => b.age < b.life);
  }

  /** Draw Back Layer (z < character): perspective ground ring (scaleY 0.38) + back particles */
  public drawBack(ctx: CanvasRenderingContext2D, botX: number, botBaselineY: number, reducedMotion: boolean): void {
    if (reducedMotion) return;
    ctx.save();
    if (this.auraEnabled) {
      const pal = ZONE_META[this.auraZone].palette;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(botX, botBaselineY);
      ctx.scale(1, 0.38);
      ctx.rotate(this.auraTime * 1.3);
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.strokeStyle = pal[2];
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.strokeStyle = pal[0];
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([12, 8]);
      ctx.stroke();
      ctx.restore();
    }
    this.drawParticleLayer(ctx, 'back');
    ctx.restore();
  }

  /** Draw Front Layer (z > character): orbiting sparks, REAL crate sprite projectiles, beams, bursts & badges */
  public drawFront(
    ctx: CanvasRenderingContext2D,
    botX: number,
    botCenterY: number,
    reducedMotion: boolean,
    images?: Record<string, HTMLImageElement>
  ): void {
    if (reducedMotion) return;
    ctx.save();

    if (this.auraEnabled) {
      const pal = ZONE_META[this.auraZone].palette;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const ang = this.auraTime * 2.6 + (i * Math.PI * 2) / 3;
        if (Math.sin(ang) >= 0) {
          const sx = botX + Math.cos(ang) * 40;
          const sy = botCenterY + Math.sin(ang) * 14;
          ctx.fillStyle = pal[2];
          ctx.globalAlpha = 0.32;
          ctx.beginPath();
          ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pal[0];
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    for (const pr of this.projectiles) {
      ctx.save();
      if (pr.type === 'beam') {
        const alpha = Math.max(0, 1 - (pr.age / pr.duration) * 0.6);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.strokeStyle = pr.palette[2];
        ctx.globalAlpha = 0.35 * alpha;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(pr.x0, pr.y0);
        ctx.lineTo(pr.tx, pr.ty);
        ctx.stroke();

        ctx.strokeStyle = pr.palette[0];
        ctx.globalAlpha = 0.95 * alpha;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(pr.x0, pr.y0);
        ctx.lineTo(pr.tx, pr.ty);
        ctx.stroke();
      } else if (pr.age <= pr.duration) {
        ctx.translate(pr.x, pr.y);
        ctx.rotate(pr.angle);
        // Additive trail glow
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = pr.palette[2];
        ctx.globalAlpha = 0.34;
        ctx.beginPath();
        ctx.ellipse(-8, 0, 20, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Draw REAL preloaded crate SVG asset (L01 compliance)
        const spriteKey = `crate_${pr.crateType}`;
        const crateImg = images?.[spriteKey];
        if (crateImg) {
          const cw = pr.crateType === 'list' ? 54 : 34;
          const ch = pr.crateType === 'list' ? 22 : 34;
          ctx.drawImage(crateImg, -cw / 2, -ch / 2, cw, ch);
        }
        // Value pill badge above crate
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.roundRect(-18, -26, 36, 14, 5);
        ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '800 9.5px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pr.label.slice(0, 6), 0, -19);
      }
      ctx.restore();
    }

    this.drawParticleLayer(ctx, 'front');

    for (const b of this.badges) {
      const alpha = Math.max(0, 1 - b.age / b.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = b.color;
      ctx.font = '800 12.5px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(b.text, b.x, b.y);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawParticleLayer(ctx: CanvasRenderingContext2D, layer: 'back' | 'front'): void {
    for (const p of this.particles) {
      if (p.layer !== layer) continue;
      const k = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      if (layer === 'front') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28 * k;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = (layer === 'front' ? 0.92 : 0.55) * k;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (layer === 'back' ? 1 + (1 - k) * 0.9 : k), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  public clear(): void {
    this.particles = [];
    this.projectiles = [];
    this.badges = [];
  }
}
