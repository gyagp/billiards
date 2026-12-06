// Pure 2D Top-Down Pool Table Blueprint & Optional Lightweight 2D Animation
// Zero dependencies — plain browser script (no npm / no bundler needed)
(function (global) {
const HALF_L = 1.27;
const HALF_W = 0.635;
const BALL_R = 0.0286;
const VISUAL_R = 0.036; // Slightly enlarged visually so ball numbers are easy to read on 2D blueprint
const POCKET_R = 0.064;

const POCKETS = [
  { x: -HALF_L + 0.02, z: -HALF_W + 0.02 },
  { x: 0, z: -HALF_W - 0.008 },
  { x: HALF_L - 0.02, z: -HALF_W + 0.02 },
  { x: -HALF_L + 0.02, z: HALF_W - 0.02 },
  { x: 0, z: HALF_W + 0.008 },
  { x: HALF_L - 0.02, z: HALF_W - 0.02 }
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function norm(x, z) {
  const len = Math.hypot(x, z) || 1;
  return { x: x / len, z: z / len, len };
}

class Table2DView {
  constructor(canvas, onInfo) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onInfo = onInfo || (() => {});

    this.preset = null;
    this.balls = [];
    this.cueBall = null;
    this.objectBall = null;
    this.isPlaying = false;
    this.cueTrail = [];
    this.objTrail = [];
    this._raf = null;
    this._lastTs = 0;

    this._resizeObserver = new ResizeObserver(() => this._resizeAndDraw());
    this._resizeObserver.observe(canvas.parentElement || canvas);
  }

  loadPreset(preset) {
    this.stop();
    this.preset = preset;
    this._resetEntities();
    this._emitInfo();
    this._resizeAndDraw();
  }

  reset() {
    this.stop();
    this._resetEntities();
    this._resizeAndDraw();
  }

  _resetEntities() {
    this.balls = [];
    this.cueTrail = [];
    this.objTrail = [];
    const p = this.preset;
    if (!p) return;

    this.cueBall = {
      x: p.cueBall.x,
      z: p.cueBall.z,
      vx: 0,
      vz: 0,
      num: 0,
      color: '#F8FAFC',
      isCue: true,
      pocketed: false,
      spinF: 0,
      spinDirX: 1,
      spinDirZ: 0,
      spinSide: 0
    };
    this.balls.push(this.cueBall);

    if (p.objectBall) {
      this.objectBall = {
        x: p.objectBall.x,
        z: p.objectBall.z,
        vx: 0,
        vz: 0,
        num: p.objectBall.number,
        color: p.objectBall.color,
        isCue: false,
        pocketed: false
      };
      this.balls.push(this.objectBall);
    } else {
      this.objectBall = null;
    }

    (p.extraBalls || []).forEach((eb) => {
      this.balls.push({
        x: eb.x,
        z: eb.z,
        vx: 0,
        vz: 0,
        num: eb.number,
        color: eb.color,
        isCue: false,
        pocketed: false
      });
    });
  }

  _computeGeometry() {
    const p = this.preset;
    if (!p || !this.cueBall) return null;

    if (!this.objectBall) {
      const tp = p.targetPoint || { x: HALF_L - BALL_R, z: 0 };
      const aim = norm(tp.x - this.cueBall.x, tp.z - this.cueBall.z);
      return {
        cueOnly: true,
        targetPt: tp,
        aimDir: aim,
        cutAngleDeg: 0,
        overlapText: '单球吃库/直杆'
      };
    }

    const ob = this.objectBall;
    const pk = p.pocket || { x: HALF_L - 0.02, z: -HALF_W + 0.02 };
    const obToPk = norm(pk.x - ob.x, pk.z - ob.z);
    // Ghost ball center is 2*BALL_R behind object ball
    const ghostX = ob.x - obToPk.x * (BALL_R * 2);
    const ghostZ = ob.z - obToPk.z * (BALL_R * 2);
    const aimDir = norm(ghostX - this.cueBall.x, ghostZ - this.cueBall.z);

    const dot = clamp(aimDir.x * obToPk.x + aimDir.z * obToPk.z, -1, 1);
    const cutAngleDeg = (Math.acos(dot) * 180) / Math.PI;

    // 90 deg tangent line direction on the natural deflection side
    const p1x = -obToPk.z;
    const p1z = obToPk.x;
    const p2x = obToPk.z;
    const p2z = -obToPk.x;
    const dot1 = aimDir.x * p1x + aimDir.z * p1z;
    const dot2 = aimDir.x * p2x + aimDir.z * p2z;
    const tangDir = dot1 >= dot2 ? { x: p1x, z: p1z } : { x: p2x, z: p2z };

    let overlapText = '正直球（满球）';
    if (cutAngleDeg >= 41) overlapText = '薄球（约 1/4 球）';
    else if (cutAngleDeg >= 24) overlapText = '半球（1/2 球基准）';
    else if (cutAngleDeg >= 10) overlapText = '厚球（约 3/4 球）';
    else if (cutAngleDeg >= 3) overlapText = '微角厚球';

    return {
      cueOnly: false,
      ghost: { x: ghostX, z: ghostZ },
      pocket: pk,
      obToPk,
      aimDir,
      tangDir,
      cutAngleDeg,
      overlapText
    };
  }

  _describeHitPoint() {
    const sy = this.preset?.spinY ?? 0;
    const sx = this.preset?.spinX ?? 0;
    let v = '正中杆（中心）';
    if (sy >= 0.65) v = '12 点高杆（中心偏上 1–1.5 皮头）';
    else if (sy >= 0.22) v = '中高杆（中心偏上 0.5–1 皮头）';
    else if (sy <= -0.65) v = '6 点低杆（中心偏下 1–1.5 皮头）';
    else if (sy <= -0.10) v = '中低定杆（中心偏下 0.5 皮头）';

    let h = '';
    if (sx >= 0.45) h = ' + 右塞（约 1 皮头）';
    else if (sx <= -0.45) h = ' + 左塞（约 1 皮头）';

    return v + h;
  }

  _describePower() {
    const pow = this.preset?.power ?? 0.5;
    const lvl = Math.max(1, Math.min(10, Math.round(pow * 10)));
    let desc = '中等穿透';
    if (lvl <= 3) desc = '轻柔推送';
    else if (lvl <= 4) desc = '中轻柔和';
    else if (lvl >= 8) desc = '强力穿透';
    else if (lvl >= 7) desc = '中大干脆';
    return { lvl, text: `${lvl} 分力 · ${desc}` };
  }

  _emitInfo() {
    const geom = this._computeGeometry();
    if (!geom) return;
    const pow = this._describePower();
    this.onInfo({
      cutAngleText: geom.cueOnly ? '单球练习' : `${geom.cutAngleDeg.toFixed(0)}° · ${geom.overlapText}`,
      hitPointText: this._describeHitPoint(),
      powerLevel: pow.lvl,
      powerText: pow.text,
      spinX: this.preset?.spinX ?? 0,
      spinY: this.preset?.spinY ?? 0
    });
  }

  play() {
    this._resetEntities();
    const geom = this._computeGeometry();
    if (!geom) return;

    const p = this.preset;
    const launchSpeed = 0.78 + (p.power ?? 0.54) * 2.45;
    this.cueBall.vx = geom.aimDir.x * launchSpeed;
    this.cueBall.vz = geom.aimDir.z * launchSpeed;
    this.cueBall.spinDirX = geom.aimDir.x;
    this.cueBall.spinDirZ = geom.aimDir.z;
    this.cueBall.spinF = (p.spinY ?? 0) * launchSpeed * 1.15;
    this.cueBall.spinSide = p.spinX ?? 0;

    this.cueTrail = [{ x: this.cueBall.x, z: this.cueBall.z }];
    this.objTrail = this.objectBall ? [{ x: this.objectBall.x, z: this.objectBall.z }] : [];

    this.isPlaying = true;
    this._lastTs = performance.now();
    this._loop(this._lastTs);
  }

  stop() {
    this.isPlaying = false;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
  }

  _loop(ts) {
    if (!this.isPlaying) return;
    const dt = Math.min((ts - this._lastTs) / 1000, 0.035);
    this._lastTs = ts;

    this._stepPhysics(dt);
    this._draw();

    if (this.isPlaying) {
      this._raf = requestAnimationFrame((t) => this._loop(t));
    }
  }

  _stepPhysics(dt) {
    const sub = 6;
    const h = dt / sub;
    const minX = -HALF_L + BALL_R;
    const maxX = HALF_L - BALL_R;
    const minZ = -HALF_W + BALL_R;
    const maxZ = HALF_W - BALL_R;

    for (let s = 0; s < sub; s++) {
      for (const b of this.balls) {
        if (b.pocketed) continue;

        if (b.isCue && Math.abs(b.spinF) > 0.02) {
          const delta = b.spinF * Math.min(1, 3.2 * h);
          b.vx += b.spinDirX * delta * 0.92;
          b.vz += b.spinDirZ * delta * 0.92;
          b.spinF -= delta;
        }

        b.x += b.vx * h;
        b.z += b.vz * h;

        const spd = Math.hypot(b.vx, b.vz);
        if (spd > 0.002) {
          const newSpd = Math.max(0, spd - 0.56 * h);
          const ratio = newSpd / spd;
          b.vx *= ratio;
          b.vz *= ratio;
        } else {
          b.vx = 0;
          b.vz = 0;
        }

        for (const pk of POCKETS) {
          if (Math.hypot(b.x - pk.x, b.z - pk.z) < POCKET_R * 0.92) {
            b.pocketed = true;
            b.vx = 0;
            b.vz = 0;
            break;
          }
        }
        if (b.pocketed) continue;

        const rest = 0.80;
        if (b.x < minX) {
          b.x = minX;
          b.vx = Math.abs(b.vx) * rest;
          if (b.isCue && Math.abs(b.spinSide) > 0.05) {
            b.vz -= b.spinSide * Math.abs(b.vx) * 0.52;
            b.spinSide *= 0.35;
          }
        } else if (b.x > maxX) {
          b.x = maxX;
          b.vx = -Math.abs(b.vx) * rest;
          if (b.isCue && Math.abs(b.spinSide) > 0.05) {
            b.vz += b.spinSide * Math.abs(b.vx) * 0.52;
            b.spinSide *= 0.35;
          }
        }
        if (b.z < minZ) {
          b.z = minZ;
          b.vz = Math.abs(b.vz) * rest;
          if (b.isCue && Math.abs(b.spinSide) > 0.05) {
            b.vx += b.spinSide * Math.abs(b.vz) * 0.52;
            b.spinSide *= 0.35;
          }
        } else if (b.z > maxZ) {
          b.z = maxZ;
          b.vz = -Math.abs(b.vz) * rest;
          if (b.isCue && Math.abs(b.spinSide) > 0.05) {
            b.vx -= b.spinSide * Math.abs(b.vz) * 0.52;
            b.spinSide *= 0.35;
          }
        }
      }

      // Ball-to-ball collisions
      for (let i = 0; i < this.balls.length; i++) {
        for (let j = i + 1; j < this.balls.length; j++) {
          const a = this.balls[i];
          const b = this.balls[j];
          if (a.pocketed || b.pocketed) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_R * 2;
          if (dist < minDist && dist > 0.0001) {
            const nx = dx / dist;
            const nz = dz / dist;
            const ov = (minDist - dist) * 0.5;
            a.x -= nx * ov;
            a.z -= nz * ov;
            b.x += nx * ov;
            b.z += nz * ov;

            const rvx = a.vx - b.vx;
            const rvz = a.vz - b.vz;
            const velN = rvx * nx + rvz * nz;
            if (velN > 0) {
              const imp = (1.96 * velN) / 2;
              a.vx -= nx * imp;
              a.vz -= nz * imp;
              b.vx += nx * imp;
              b.vz += nz * imp;
              if (a.isCue) a.spinF *= 0.92;
              if (b.isCue) b.spinF *= 0.92;
            }
          }
        }
      }
    }

    if (this.cueBall && !this.cueBall.pocketed) {
      const last = this.cueTrail[this.cueTrail.length - 1];
      if (!last || Math.hypot(this.cueBall.x - last.x, this.cueBall.z - last.z) > 0.025) {
        this.cueTrail.push({ x: this.cueBall.x, z: this.cueBall.z });
      }
    }
    if (this.objectBall && !this.objectBall.pocketed) {
      const last = this.objTrail[this.objTrail.length - 1];
      if (!last || Math.hypot(this.objectBall.x - last.x, this.objectBall.z - last.z) > 0.025) {
        this.objTrail.push({ x: this.objectBall.x, z: this.objectBall.z });
      }
    }

    let moving = false;
    for (const b of this.balls) {
      if (!b.pocketed && (Math.hypot(b.vx, b.vz) > 0.015 || (b.isCue && Math.abs(b.spinF) > 0.04))) {
        moving = true;
        break;
      }
    }
    if (!moving) {
      this.isPlaying = false;
    }
  }

  _resizeAndDraw() {
    const parent = this.canvas.parentElement;
    const cssW = Math.max(300, parent ? parent.clientWidth : 640);
    const cssH = Math.round(cssW * 0.54);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.cssW = cssW;
    this.cssH = cssH;
    this._draw();
  }

  _worldToScreen(wx, wz) {
    const pad = Math.max(24, this.cssW * 0.055);
    const feltW = this.cssW - pad * 2;
    const feltH = this.cssH - pad * 2;
    const sx = pad + ((wx + HALF_L) / (HALF_L * 2)) * feltW;
    const sy = pad + ((wz + HALF_W) / (HALF_W * 2)) * feltH;
    const scale = feltW / (HALF_L * 2);
    return { sx, sy, scale, pad, feltW, feltH };
  }

  _drawArrow(ctx, x1, y1, x2, y2, color, width = 2.2, dashed = false) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    if (dashed) ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const ang = Math.atan2(y2 - y1, x2 - x1);
    const head = 8;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - 0.42), y2 - head * Math.sin(ang - 0.42));
    ctx.lineTo(x2 - head * Math.cos(ang + 0.42), y2 - head * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _draw() {
    const ctx = this.ctx;
    if (!ctx || !this.cssW) return;
    const { scale, pad, feltW, feltH } = this._worldToScreen(0, 0);

    ctx.clearRect(0, 0, this.cssW, this.cssH);

    // 1. Outer Mahogany Wood Frame
    const r = 14;
    ctx.fillStyle = '#4B2816';
    ctx.beginPath();
    ctx.roundRect(2, 2, this.cssW - 4, this.cssH - 4, r);
    ctx.fill();
    ctx.strokeStyle = '#7C4828';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 2. Emerald Felt Surface with subtle tournament spotlight gradient
    const feltGrad = ctx.createRadialGradient(
      this.cssW * 0.5,
      this.cssH * 0.48,
      feltH * 0.1,
      this.cssW * 0.5,
      this.cssH * 0.5,
      feltW * 0.68
    );
    feltGrad.addColorStop(0, '#12855F');
    feltGrad.addColorStop(1, '#09523A');
    ctx.fillStyle = feltGrad;
    ctx.beginPath();
    ctx.roundRect(pad, pad, feltW, feltH, 5);
    ctx.fill();

    // Inner cushion border
    ctx.strokeStyle = '#063B2A';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 3. Head string (开球线) & spots (置球点)
    const headX = pad + feltW * 0.25;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(headX, pad);
    ctx.lineTo(headX, pad + feltH);
    ctx.stroke();
    ctx.restore();

    // Head spot, Center spot, Foot spot
    [0.25, 0.5, 0.75].forEach((f) => {
      ctx.fillStyle = 'rgba(254, 243, 199, 0.65)';
      ctx.beginPath();
      ctx.arc(pad + feltW * f, pad + feltH * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // Subtle labels on felt
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.font = '11px sans-serif';
    ctx.fillText('开球线', headX - 18, pad + feltH - 8);

    // 4. Rail Diamond Sights (18 ivory diamonds — essential for real table setup!)
    ctx.fillStyle = '#FDE68A';
    for (let i = 1; i <= 7; i++) {
      if (i === 4) continue;
      const dx = pad + (feltW * i) / 8;
      [pad * 0.5, this.cssH - pad * 0.5].forEach((dy) => {
        ctx.beginPath();
        ctx.arc(dx, dy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    for (let i = 1; i <= 3; i++) {
      const dy = pad + (feltH * i) / 4;
      [pad * 0.5, this.cssW - pad * 0.5].forEach((dx) => {
        ctx.beginPath();
        ctx.arc(dx, dy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 5. 6 Pockets
    POCKETS.forEach((pk) => {
      const { sx, sy } = this._worldToScreen(pk.x, pk.z);
      const pr = POCKET_R * scale * 0.85;
      ctx.fillStyle = '#070B10';
      ctx.beginPath();
      ctx.arc(sx, sy, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // 6. Static Tactical Guide Lines (when not playing animation) OR Dynamic Trails (when playing/finished)
    const hasTrails = this.cueTrail.length > 1;
    if (!this.isPlaying && !hasTrails) {
      this._drawBlueprintGuides(ctx, scale);
    } else {
      this._drawTrails(ctx);
    }

    // 7. Balls
    const ballPx = Math.max(9.5, VISUAL_R * scale);
    for (const b of this.balls) {
      if (b.pocketed) continue;
      const { sx, sy } = this._worldToScreen(b.x, b.z);

      // Drop shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.arc(sx + 2, sy + 2.5, ballPx, 0, Math.PI * 2);
      ctx.fill();

      // Ball body gradient
      const g = ctx.createRadialGradient(sx - ballPx * 0.3, sy - ballPx * 0.3, ballPx * 0.15, sx, sy, ballPx);
      if (b.isCue) {
        g.addColorStop(0, '#FFFFFF');
        g.addColorStop(0.75, '#E2E8F0');
        g.addColorStop(1, '#94A3B8');
      } else {
        g.addColorStop(0, b.color);
        g.addColorStop(1, b.color);
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, ballPx, 0, Math.PI * 2);
      ctx.fill();

      // Specular highlight
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(sx - ballPx * 0.28, sy - ballPx * 0.28, ballPx * 0.32, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = b.isCue ? '#475569' : 'rgba(15,23,42,0.7)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (b.isCue) {
        // Red calibration dot on cue ball
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // White number circle
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(sx, sy, ballPx * 0.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.font = `bold ${Math.max(8, Math.round(ballPx * 0.72))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(b.num), sx, sy + 0.5);
      }
    }
  }

  _drawBlueprintGuides(ctx, scale) {
    const geom = this._computeGeometry();
    if (!geom || !this.cueBall) return;

    const cbScr = this._worldToScreen(this.cueBall.x, this.cueBall.z);
    const ballPx = Math.max(9.5, VISUAL_R * scale);

    // Draw simplified cue stick behind cue ball
    const stickStartX = cbScr.sx - geom.aimDir.x * (ballPx + 8);
    const stickStartY = cbScr.sy - geom.aimDir.z * (ballPx + 8);
    const stickEndX = cbScr.sx - geom.aimDir.x * (ballPx + 115);
    const stickEndY = cbScr.sy - geom.aimDir.z * (ballPx + 115);
    ctx.save();
    ctx.strokeStyle = '#E5C69A';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(stickStartX, stickStartY);
    ctx.lineTo(stickEndX, stickEndY);
    ctx.stroke();
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(stickStartX, stickStartY);
    ctx.lineTo(stickStartX - geom.aimDir.x * 6, stickStartY - geom.aimDir.z * 6);
    ctx.stroke();
    ctx.restore();

    if (geom.cueOnly) {
      const tpScr = this._worldToScreen(geom.targetPt.x, geom.targetPt.z);
      this._drawArrow(ctx, cbScr.sx, cbScr.sy, tpScr.sx, tpScr.sy, '#FBBF24', 2.4, false);

      // Compute 1-rail bounce preview (including English throw!)
      const sx = this.preset?.spinX ?? 0;
      let rx = geom.aimDir.x;
      let rz = geom.aimDir.z;
      if (Math.abs(geom.targetPt.x) >= HALF_L - 0.08) {
        rx = -rx;
        rz += sx * Math.abs(rx) * 0.52;
      } else {
        rz = -rz;
        rx += sx * Math.abs(rz) * 0.52;
      }
      const rNorm = norm(rx, rz);
      const bounceEnd = this._worldToScreen(
        clamp(geom.targetPt.x + rNorm.x * 1.05, -HALF_L + BALL_R, HALF_L - BALL_R),
        clamp(geom.targetPt.z + rNorm.z * 1.05, -HALF_W + BALL_R, HALF_W - BALL_R)
      );
      this._drawArrow(ctx, tpScr.sx, tpScr.sy, bounceEnd.sx, bounceEnd.sy, '#38BDF8', 2.2, true);
      return;
    }

    const obScr = this._worldToScreen(this.objectBall.x, this.objectBall.z);
    const ghScr = this._worldToScreen(geom.ghost.x, geom.ghost.z);
    const pkScr = this._worldToScreen(geom.pocket.x, geom.pocket.z);

    // 1. Object ball -> Pocket line
    this._drawArrow(ctx, obScr.sx, obScr.sy, pkScr.sx, pkScr.sy, 'rgba(255,255,255,0.9)', 2.2, true);

    // 2. Cue ball -> Ghost ball aiming line
    this._drawArrow(ctx, cbScr.sx, cbScr.sy, ghScr.sx, ghScr.sy, '#FBBF24', 2.4, false);

    // 3. Ghost ball dashed circle
    ctx.save();
    ctx.fillStyle = 'rgba(253, 230, 138, 0.22)';
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(ghScr.sx, ghScr.sy, ballPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 4. 90° Tangent line (for angled shots)
    if (geom.cutAngleDeg >= 4) {
      const tEnd = this._worldToScreen(
        clamp(geom.ghost.x + geom.tangDir.x * 0.55, -HALF_L + BALL_R, HALF_L - BALL_R),
        clamp(geom.ghost.z + geom.tangDir.z * 0.55, -HALF_W + BALL_R, HALF_W - BALL_R)
      );
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(ghScr.sx, ghScr.sy);
      ctx.lineTo(tEnd.sx, tEnd.sy);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Expected post-impact cue ball path curve (Follow / Stun / Draw)
    const sy = this.preset?.spinY ?? 0;
    const pow = this.preset?.power ?? 0.54;
    const speedMag = 0.65 + pow * 0.9;
    const sinCut = Math.sin((geom.cutAngleDeg * Math.PI) / 180);
    let vx = geom.tangDir.x * speedMag * Math.max(0.02, sinCut);
    let vz = geom.tangDir.z * speedMag * Math.max(0.02, sinCut);
    const impX = geom.aimDir.x * sy * speedMag * 0.85;
    const impZ = geom.aimDir.z * sy * speedMag * 0.85;

    let cx = geom.ghost.x;
    let cz = geom.ghost.z;
    const pts = [{ x: cx, z: cz }];
    for (let i = 0; i < 24; i++) {
      const dt = 0.036;
      if (i < 13) {
        vx += impX * dt * 1.85;
        vz += impZ * dt * 1.85;
      }
      vx *= 0.94;
      vz *= 0.94;
      cx += vx * dt;
      cz += vz * dt;
      if (Math.abs(cx) > HALF_L - BALL_R || Math.abs(cz) > HALF_W - BALL_R) {
        cx = clamp(cx, -HALF_L + BALL_R, HALF_L - BALL_R);
        cz = clamp(cz, -HALF_W + BALL_R, HALF_W - BALL_R);
        pts.push({ x: cx, z: cz });
        break;
      }
      pts.push({ x: cx, z: cz });
    }

    if (pts.length > 2) {
      const lastPt = pts[pts.length - 1];
      if (Math.hypot(lastPt.x - geom.ghost.x, lastPt.z - geom.ghost.z) > 0.06) {
        const pathColor = sy > 0.18 ? '#FACC15' : sy < -0.18 ? '#22D3EE' : '#F8FAFC';
        ctx.save();
        ctx.strokeStyle = pathColor;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          const sc = this._worldToScreen(pt.x, pt.z);
          if (idx === 0) ctx.moveTo(sc.sx, sc.sy);
          else ctx.lineTo(sc.sx, sc.sy);
        });
        ctx.stroke();

        // Arrowhead at end
        const pPrev = this._worldToScreen(pts[pts.length - 2].x, pts[pts.length - 2].z);
        const pEnd = this._worldToScreen(lastPt.x, lastPt.z);
        this._drawArrow(ctx, pPrev.sx, pPrev.sy, pEnd.sx, pEnd.sy, pathColor, 2.4, false);
        ctx.restore();
      }
    }
  }

  _drawTrails(ctx) {
    if (this.cueTrail.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      this.cueTrail.forEach((pt, i) => {
        const sc = this._worldToScreen(pt.x, pt.z);
        if (i === 0) ctx.moveTo(sc.sx, sc.sy);
        else ctx.lineTo(sc.sx, sc.sy);
      });
      ctx.stroke();
      ctx.restore();
    }
    if (this.objTrail.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      this.objTrail.forEach((pt, i) => {
        const sc = this._worldToScreen(pt.x, pt.z);
        if (i === 0) ctx.moveTo(sc.sx, sc.sy);
        else ctx.lineTo(sc.sx, sc.sy);
      });
      ctx.stroke();
      ctx.restore();
    }
  }
}

global.Table2DView = Table2DView;
})(window);
