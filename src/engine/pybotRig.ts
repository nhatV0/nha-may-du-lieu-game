import type { PyBotPose } from '../core/types';
import { RESET_ACT_KINEMATICS, type ActKinematics } from './vfx2dJuice';

/** Locked exact pivot sockets from step-game-3 (120x130 local rig space, baseline y = 124) */
export const PYBOT_SOCKETS = Object.freeze({
  root: { x: 60, y: 124 },
  legs: { x: 60, y: 104 },
  armFar: { x: 35, y: 77 },
  torsoNeck: { x: 60, y: 88 },
  armNear: { x: 85, y: 77 },
  headHelmet: { x: 60, y: 66 },
  antenna: { x: 60, y: 22 },
  muzzle: { x: 96, y: 96 },
});

/** Natural random blink controller (2.5-6.0s random, 15% double blink spaced 250ms, 140ms dur) */
export class NaturalBlinkController {
  private nextBlinkAt = 0;
  private blinkStart = 0;
  private blinkDur = 140;

  constructor(now = performance.now()) {
    this.nextBlinkAt = now + 2600;
  }

  public getScaleY(now: number, pose: PyBotPose, reducedMotion: boolean): number {
    // L05: No blink timers when reduced motion is active
    if (reducedMotion || pose !== 'idle') return 1;
    if (now >= this.nextBlinkAt) {
      this.blinkStart = now;
      this.blinkDur = 130 + Math.random() * 30;
      const isDouble = Math.random() < 0.15;
      this.nextBlinkAt = isDouble ? now + 250 : now + 2500 + Math.random() * 3500;
    }
    const elapsed = now - this.blinkStart;
    if (elapsed >= 0 && elapsed < this.blinkDur) {
      const t = elapsed / this.blinkDur;
      return Math.max(0.08, Math.abs(Math.cos(t * Math.PI)));
    }
    return 1;
  }

  public reset(): void {
    this.blinkStart = 0;
    this.nextBlinkAt = performance.now() + 2800;
  }
}

export interface DrawPyBotOptions {
  pose: PyBotPose;
  timeSec: number;
  nowMs: number;
  facing: 1 | -1;
  reducedMotion: boolean;
  blink: NaturalBlinkController;
  act?: ActKinematics;
}

export function drawPyBot10Rig(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baselineY: number,
  scale: number,
  opts: DrawPyBotOptions
): void {
  const { pose, timeSec, nowMs, facing, reducedMotion, blink } = opts;
  const act = opts.act || RESET_ACT_KINEMATICS;

  // L04: Explicit zero-transform baseline for every bone before applying pose offsets
  let bodyX = 0;
  let bodyY = 0;
  let bodySX = 1;
  let bodySY = 1;
  let bodyRot = 0;
  let headRot = 0;
  let armFarRot = 0;
  let armNearRot = 0;
  let antRot = 0;
  let shadowScale = 1;
  let shadowAlpha = 0.45;
  let bulbColor = '#0EA5E9';

  // Follow-through delayed time for antenna (95ms lag)
  const t = reducedMotion ? 0 : timeSec;
  const tLag = reducedMotion ? 0 : Math.max(0, timeSec - 0.095);
  const blinkY = blink.getScaleY(nowMs, pose, reducedMotion);

  if (pose === 'idle') {
    if (!reducedMotion) {
      const breath = Math.sin(t * 2.35);
      bodyY = -1.2 - breath * 1.3;
      bodySX = 1 - breath * 0.01;
      bodySY = 1 + breath * 0.018;
      antRot = Math.sin(tLag * 2.35) * 0.11;
      shadowScale = 1 - breath * 0.04;
    }
    bulbColor = '#0EA5E9';
  } else if (pose === 'thinking') {
    headRot = (8 + (reducedMotion ? 0 : Math.sin(t * 3.1) * 2)) * (Math.PI / 180);
    armNearRot = (-118 + (reducedMotion ? 0 : Math.sin(t * 3.1) * 4)) * (Math.PI / 180);
    armFarRot = 10 * (Math.PI / 180);
    antRot = reducedMotion ? 0 : Math.sin(tLag * 3.1) * 0.09;
    bulbColor = '#F59E0B';
  } else if (pose === 'working') {
    const w = reducedMotion ? 0 : Math.sin(t * 10);
    bodyRot = (3 + w * 2) * (Math.PI / 180);
    bodyY = w * 1.4;
    armNearRot = (6 + w * 22) * (Math.PI / 180);
    armFarRot = (-4 - w * 16) * (Math.PI / 180);
    antRot = reducedMotion ? 0 : Math.sin(tLag * 10) * 0.14;
    bulbColor = '#38BDF8';
  } else if (pose === 'step') {
    headRot = (6 + (reducedMotion ? 0 : Math.sin(t * 6) * 2.5)) * (Math.PI / 180);
    armNearRot = -34 * (Math.PI / 180);
    bulbColor = '#10B981';
  } else if (pose === 'panic') {
    if (!reducedMotion) {
      bodyY = Math.sin(t * 32) * 1.6;
      bodyRot = Math.sin(t * 28) * 0.04;
      armFarRot = (140 + Math.sin(t * 26) * 14) * (Math.PI / 180);
      armNearRot = (-140 - Math.sin(t * 26) * 14) * (Math.PI / 180);
      antRot = Math.sin(tLag * 28) * 0.25;
    } else {
      armFarRot = 135 * (Math.PI / 180);
      armNearRot = -135 * (Math.PI / 180);
    }
    bulbColor = !reducedMotion && Math.floor(t * 12) % 2 === 0 ? '#EF4444' : '#FCA5A5';
  } else if (pose === 'happy') {
    if (!reducedMotion) {
      const jump = Math.abs(Math.sin(t * 4.2));
      bodyY = -jump * 15;
      bodySX = 1.06 - jump * 0.12;
      bodySY = 0.93 + jump * 0.14;
      shadowScale = 1.04 - jump * 0.35;
      shadowAlpha = 0.46 - jump * 0.22;
      antRot = Math.sin(tLag * 4.2) * 0.16;
    }
    armFarRot = 142 * (Math.PI / 180);
    armNearRot = -142 * (Math.PI / 180);
    bulbColor = '#F59E0B';
  }

  // Merge 4-phase ActRunner kinematics cleanly
  bodyX += act.bodyX;
  bodyY += act.bodyY;
  bodySX *= act.bodyScaleX;
  bodySY *= act.bodyScaleY;
  bodyRot += act.bodyRot;
  armNearRot += act.armNearRot;

  ctx.save();
  ctx.translate(cx, baselineY);
  ctx.scale(scale * facing, scale);
  ctx.translate(-PYBOT_SOCKETS.root.x, -PYBOT_SOCKETS.root.y);

  // Layer z30: Shadow (locked to ground baseline y = 124)
  if (!reducedMotion) {
    ctx.save();
    ctx.translate(PYBOT_SOCKETS.root.x, PYBOT_SOCKETS.root.y);
    ctx.scale(shadowScale, 1);
    ctx.beginPath();
    ctx.ellipse(0, 0, 29, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(2, 6, 23, ${shadowAlpha})`;
    ctx.fill();
    ctx.restore();
  }

  // Root Transform for all character bones
  ctx.save();
  ctx.translate(PYBOT_SOCKETS.root.x + bodyX, PYBOT_SOCKETS.root.y + bodyY);
  ctx.rotate(bodyRot);
  ctx.scale(bodySX, bodySY);
  ctx.translate(-PYBOT_SOCKETS.root.x, -PYBOT_SOCKETS.root.y);

  // Layer z32: Legs
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.5;
  ctx.fillStyle = '#64748B';
  ctx.beginPath(); ctx.roundRect(42, 102, 12, 16, 4); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(66, 102, 12, 16, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.beginPath(); ctx.roundRect(38, 114, 18, 8, 4); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(64, 114, 18, 8, 4); ctx.fill(); ctx.stroke();

  // Layer z33: Far Arm (behind Torso, locked at upper shoulder socket 35,77)
  ctx.save();
  ctx.translate(PYBOT_SOCKETS.armFar.x, PYBOT_SOCKETS.armFar.y);
  ctx.rotate(armFarRot);
  ctx.translate(-PYBOT_SOCKETS.armFar.x, -PYBOT_SOCKETS.armFar.y);
  ctx.fillStyle = '#94A3B8';
  ctx.beginPath(); ctx.roundRect(23, 72, 14, 24, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath(); ctx.arc(30, 96, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();

  // Layer z34: Torso + Static Neck
  ctx.fillStyle = '#64748B';
  ctx.beginPath(); ctx.roundRect(52, 62, 16, 9, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath(); ctx.roundRect(34, 68, 52, 38, 11); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath(); ctx.roundRect(38, 72, 18, 5, 2.5); ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.beginPath(); ctx.roundRect(44, 78, 32, 18, 5); ctx.fill();
  ctx.fillStyle = bulbColor;
  ctx.beginPath(); ctx.arc(53, 87, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#10B981';
  ctx.beginPath(); ctx.roundRect(60, 84.5, 11, 5, 2); ctx.fill();

  // Layer z35: Near Arm (in front of Torso, locked at shoulder socket 85,77)
  ctx.save();
  ctx.translate(PYBOT_SOCKETS.armNear.x, PYBOT_SOCKETS.armNear.y);
  ctx.rotate(armNearRot);
  ctx.translate(-PYBOT_SOCKETS.armNear.x, -PYBOT_SOCKETS.armNear.y);
  ctx.fillStyle = '#94A3B8';
  ctx.beginPath(); ctx.roundRect(83, 72, 14, 24, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath(); ctx.arc(90, 96, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();

  // Layer z36 + z37: Head + Safety Helmet + Lightning Emblem + Visor Sprite Swap + Antenna
  ctx.save();
  ctx.translate(PYBOT_SOCKETS.headHelmet.x, PYBOT_SOCKETS.headHelmet.y);
  ctx.rotate(headRot);
  ctx.translate(-PYBOT_SOCKETS.headHelmet.x, -PYBOT_SOCKETS.headHelmet.y);

  // Antenna (follow-through lag)
  ctx.save();
  ctx.translate(PYBOT_SOCKETS.antenna.x, PYBOT_SOCKETS.antenna.y);
  ctx.rotate(antRot);
  ctx.translate(-PYBOT_SOCKETS.antenna.x, -PYBOT_SOCKETS.antenna.y);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(60, 22); ctx.lineTo(60, 11); ctx.stroke();
  ctx.fillStyle = bulbColor;
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(60, 8, 5.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(58.3, 6.4, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Ear bolts & closed-jaw Head Shell
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.5;
  ctx.fillStyle = '#64748B';
  ctx.beginPath(); ctx.roundRect(27, 45, 6, 14, 3); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(87, 45, 6, 14, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath(); ctx.roundRect(31, 38, 58, 30, 11); ctx.fill(); ctx.stroke();

  // Safety Helmet Dome + Cream Highlight + Signature Lightning Emblem
  ctx.beginPath();
  ctx.moveTo(31, 38);
  ctx.bezierCurveTo(31, 18, 89, 18, 89, 38);
  ctx.closePath();
  ctx.fillStyle = '#F59E0B';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(36, 32);
  ctx.quadraticCurveTo(44, 24, 54, 24);
  ctx.strokeStyle = 'rgba(254, 243, 199, 0.78)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(61, 24); ctx.lineTo(56, 31); ctx.lineTo(60, 31);
  ctx.lineTo(58, 36); ctx.lineTo(65, 29); ctx.lineTo(61, 29);
  ctx.closePath();
  ctx.fillStyle = '#FEF08A';
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.3;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.fillStyle = '#D97706';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.roundRect(24, 36, 72, 6, 3); ctx.fill(); ctx.stroke();

  // Dark Visor
  ctx.fillStyle = '#0F172A';
  ctx.beginPath(); ctx.roundRect(37, 43, 46, 20, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(41, 47); ctx.lineTo(49, 47);
  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Visor Eyes (Sprite Swap 6 states + natural blink)
  ctx.save();
  ctx.translate(60, 53);
  ctx.scale(1, blinkY);
  ctx.translate(-60, -53);
  if (pose === 'idle') {
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath(); ctx.arc(49.5, 53, 4.5, 0, Math.PI * 2); ctx.arc(70.5, 53, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(51, 51.4, 1.5, 0, Math.PI * 2); ctx.arc(72, 51.4, 1.5, 0, Math.PI * 2); ctx.fill();
  } else if (pose === 'thinking') {
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath(); ctx.arc(51.5, 51.5, 4.2, 0, Math.PI * 2); ctx.arc(72.5, 51.5, 4.2, 0, Math.PI * 2); ctx.fill();
  } else if (pose === 'working') {
    ctx.fillStyle = '#34D399';
    ctx.beginPath(); ctx.roundRect(44.5, 50, 10, 5.5, 2.5); ctx.fill();
    ctx.beginPath(); ctx.roundRect(65.5, 50, 10, 5.5, 2.5); ctx.fill();
  } else if (pose === 'step') {
    ctx.fillStyle = '#10B981';
    ctx.beginPath(); ctx.roundRect(42, 51, 36, 4.5, 2.2); ctx.fill();
    ctx.fillStyle = '#D1FAE5';
    ctx.beginPath(); ctx.arc(60, 53.2, 3.2, 0, Math.PI * 2); ctx.fill();
  } else if (pose === 'panic') {
    ctx.strokeStyle = '#F87171';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(45, 49); ctx.lineTo(53, 57); ctx.moveTo(53, 49); ctx.lineTo(45, 57);
    ctx.moveTo(67, 49); ctx.lineTo(75, 57); ctx.moveTo(75, 49); ctx.lineTo(67, 57);
    ctx.stroke();
  } else if (pose === 'happy') {
    ctx.strokeStyle = '#4ADE80';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(44, 55); ctx.quadraticCurveTo(49.5, 48, 55, 55);
    ctx.moveTo(65, 55); ctx.quadraticCurveTo(70.5, 48, 76, 55);
    ctx.stroke();
  }
  ctx.restore();

  // Layer z38: Front Step Laser Beam / Thinking Bubble (skipped if reducedMotion)
  if (!reducedMotion && pose === 'step') {
    ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
    ctx.beginPath();
    ctx.moveTo(72, 54); ctx.lineTo(82, 54); ctx.lineTo(148, 120); ctx.lineTo(98, 120);
    ctx.closePath();
    ctx.fill();
  }
  if (!reducedMotion && pose === 'thinking') {
    const dy = Math.sin(t * 4) * 3;
    ctx.fillStyle = '#FBBF24';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(98, 28 + dy, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath(); ctx.arc(109, 17 + dy, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#B45309';
    ctx.font = '900 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', 109, 20.5 + dy);
  }

  ctx.restore(); // head
  ctx.restore(); // root bones
  ctx.restore(); // canvas frame
}
