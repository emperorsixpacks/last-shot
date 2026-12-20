import * as Phaser from "phaser";
import type { Outcome, Power, Zone } from "@last-shot/game-rules";
import { ZONES } from "@last-shot/game-rules";
import { BALL_SPOT, COLORS, GOAL, H, W, ZONE_CENTER, ZONE_RADIUS } from "./geometry";
import { sfx } from "./sfx";

export type ArenaMode = "aim" | "dive" | "none";

export interface PlayKickArgs {
  zone: Zone;
  power: Power;
  /** null = keeper timed out and does not move. */
  keeperZone: Zone | null;
  outcome: Outcome;
}

const FLIGHT_MS: Record<Power, number> = { controlled: 720, driven: 520, blasted: 380 };
const ARC_PX: Record<Power, number> = { controlled: 34, driven: 18, blasted: 8 };
const HIT_KEYS: Record<Zone, string> = { TL: "1", TR: "2", BL: "3", BR: "4", C: "5" };

/**
 * Renderer only. It animates a result handed to it by the rules layer and
 * never decides goal/save/miss, timing of choices, or score.
 */
export class ArenaScene extends Phaser.Scene {
  onZoneClick?: (zone: Zone) => void;
  reducedMotion = false;

  private mode: ArenaMode = "none";
  private selected: Zone | null = null;
  private hover: Zone | null = null;
  private ringGfx = new Map<Zone, Phaser.GameObjects.Graphics>();
  private net!: Phaser.GameObjects.Container;
  private keeper!: Phaser.GameObjects.Container;
  private striker!: Phaser.GameObjects.Container;
  private kickLeg!: Phaser.GameObjects.Graphics;
  private ball!: Phaser.GameObjects.Container;
  private ballShadow!: Phaser.GameObjects.Ellipse;
  private idleTween?: Phaser.Tweens.Tween;
  private busy = false;
  private keyHints: Phaser.GameObjects.Text[] = [];

  constructor() {
    super("arena");
  }

  create() {
    this.drawSky();
    this.drawCrowd();
    this.drawLights();
    this.drawPitch();
    this.drawGoal();
    this.createKeeper();
    this.createStriker();
    this.createBall();
    this.createZoneRings();
    this.startIdle();
  }

  // ---------- public API ----------
  setMode(mode: ArenaMode) {
    this.mode = mode;
    this.refreshRings();
    this.input.setDefaultCursor(mode === "none" ? "default" : "pointer");
  }

  setSelection(zone: Zone | null) {
    this.selected = zone;
    this.refreshRings();
  }

  get isBusy() {
    return this.busy;
  }

  async playKick(args: PlayKickArgs): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.setMode("none");
    this.selected = args.zone === this.selected ? this.selected : null;
    this.refreshRings();
    this.idleTween?.stop();
    try {
      await this.runKick(args);
    } finally {
      this.resetActors();
      this.busy = false;
    }
  }

  // ---------- helpers ----------
  private ms(n: number) {
    return this.reducedMotion ? Math.max(40, n * 0.25) : n;
  }

  private wait(ms: number) {
    return new Promise<void>((res) => this.time.delayedCall(ms, res));
  }

  private tweenTo(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((res) => this.tweens.add({ ...config, onComplete: () => res() }));
  }

  // ---------- scene drawing ----------
  private drawSky() {
    const g = this.add.graphics();
    const bands = 28;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(
        new Phaser.Display.Color(4, 9, 14),
        new Phaser.Display.Color(14, 36, 38),
        100,
        Math.round(t * 100),
      );
      g.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b), 1);
      g.fillRect(0, (i * 310) / bands, W, 310 / bands + 1);
    }
  }

  private drawCrowd() {
    const g = this.add.graphics();
    g.fillStyle(0x0b1a17, 1);
    g.fillRect(0, 130, W, 170);
    const rng = new Phaser.Math.RandomDataGenerator(["last-shot-crowd"]);
    const palette = [0x2a4a42, 0x35574d, 0x4b6b5e, 0x7a6a4a, 0x3e5a6e, 0x23403a];
    for (let row = 0; row < 7; row++) {
      const y = 148 + row * 20;
      for (let x = -10 + (row % 2) * 7; x < W + 10; x += 14) {
        g.fillStyle(rng.pick(palette), 0.55 + row * 0.05);
        g.fillCircle(x + rng.between(-2, 2), y + rng.between(-2, 2), 4.5);
      }
    }
    // ad boards, original and unbranded
    g.fillStyle(0x10231e, 1);
    g.fillRect(0, 288, W, 18);
    g.fillStyle(COLORS.accent, 0.7);
    for (let x = 20; x < W; x += 120) g.fillRect(x, 294, 60, 6);
  }

  private drawLights() {
    const g = this.add.graphics();
    const poles = [60, 250, 650, 840];
    for (const x of poles) {
      g.fillStyle(0x0a1512, 1);
      g.fillRect(x - 3, 40, 6, 100);
      for (let i = 4; i >= 1; i--) {
        g.fillStyle(0xe9fff6, 0.05 * i);
        g.fillCircle(x, 40, 22 * i);
      }
      g.fillStyle(0xf3fff9, 1);
      for (let c = -1; c <= 1; c++) g.fillRect(x - 14 + c * 11 + 11, 28, 8, 8);
    }
  }

  private drawPitch() {
    const g = this.add.graphics();
    const horizon = 306;
    const bands = 12;
    let y = horizon;
    let h = 12;
    for (let i = 0; i < bands && y < H; i++) {
      g.fillStyle(i % 2 === 0 ? 0x1d5a3a : 0x226a43, 1);
      g.fillRect(0, y, W, h + 1);
      y += h;
      h *= 1.28;
    }
    g.fillStyle(0x1d5a3a, 1);
    g.fillRect(0, y, W, H - y);
    // light falloff toward the edges
    const vign = this.add.graphics();
    vign.fillStyle(0x000000, 0.16);
    vign.fillRect(0, horizon, 90, H);
    vign.fillRect(W - 90, horizon, 90, H);

    const line = this.add.graphics();
    line.lineStyle(3, 0xe6f6ee, 0.75);
    line.lineBetween(110, GOAL.bottom, W - 110, GOAL.bottom);
    // penalty box
    line.beginPath();
    line.moveTo(185, GOAL.bottom);
    line.lineTo(5, H + 10);
    line.moveTo(W - 185, GOAL.bottom);
    line.lineTo(W - 5, H + 10);
    line.strokePath();
    // six-yard box
    line.beginPath();
    line.moveTo(335, GOAL.bottom);
    line.lineTo(285, 410);
    line.lineTo(W - 285, 410);
    line.lineTo(W - 335, GOAL.bottom);
    line.strokePath();
    // penalty spot
    line.fillStyle(0xe6f6ee, 0.9);
    line.fillEllipse(BALL_SPOT.x, BALL_SPOT.y + 18, 14, 6);
  }

  private drawGoal() {
    const { left, right, top, bottom } = GOAL;
    this.net = this.add.container(0, 0);
    const back = this.add.graphics();
    back.fillStyle(0x050d0b, 0.55);
    back.fillRect(left, top, right - left, bottom - top);
    back.lineStyle(1, 0xe6f6ee, 0.22);
    for (let x = left; x <= right; x += 18) back.lineBetween(x, top, x, bottom);
    for (let y = top; y <= bottom; y += 15) back.lineBetween(left, y, right, y);
    // depth lines
    back.lineStyle(1, 0xe6f6ee, 0.12);
    back.lineBetween(left, top, left + 22, top - 14);
    back.lineBetween(right, top, right - 22, top - 14);
    back.lineBetween(left + 22, top - 14, right - 22, top - 14);
    this.net.add(back);

    const frame = this.add.graphics();
    frame.lineStyle(8, 0xf3f8f5, 1);
    frame.beginPath();
    frame.moveTo(left, bottom);
    frame.lineTo(left, top);
    frame.lineTo(right, top);
    frame.lineTo(right, bottom);
    frame.strokePath();
    frame.setDepth(30);
  }

  private createKeeper() {
    // origin = hips so rotation looks like a dive
    const k = this.add.container(450, 298);
    const g = this.add.graphics();
    g.fillStyle(0x1b2a26, 1);
    g.fillRect(-12, 0, 10, 40); // legs
    g.fillRect(2, 0, 10, 40);
    g.fillStyle(COLORS.save, 1);
    g.fillRoundedRect(-18, -46, 36, 48, 6); // torso
    g.fillStyle(0xe8c9a6, 1);
    g.fillCircle(0, -58, 11); // head
    g.fillStyle(COLORS.save, 1);
    g.fillRect(-34, -44, 16, 8); // arms out
    g.fillRect(18, -44, 16, 8);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(-38, -40, 7); // gloves
    g.fillCircle(38, -40, 7);
    k.add(g);
    k.setDepth(10);
    this.keeper = k;
  }

  private createStriker() {
    const s = this.add.container(372, 604);
    const body = this.add.graphics();
    body.fillStyle(0x1b2a26, 1);
    body.fillRect(-11, 10, 9, 34);
    body.fillStyle(COLORS.accent, 1);
    body.fillRoundedRect(-16, -34, 32, 46, 6);
    body.fillStyle(0xe8c9a6, 1);
    body.fillCircle(0, -46, 10);
    body.fillStyle(COLORS.accent, 1);
    body.fillRect(-26, -28, 10, 24);
    body.fillRect(16, -28, 10, 24);
    this.kickLeg = this.add.graphics();
    this.kickLeg.fillStyle(0x1b2a26, 1);
    this.kickLeg.fillRect(-4, 0, 9, 34);
    this.kickLeg.setPosition(8, 10);
    s.add([body, this.kickLeg]);
    s.setDepth(40);
    this.striker = s;
  }

  private createBall() {
    this.ballShadow = this.add.ellipse(BALL_SPOT.x, BALL_SPOT.y + 16, 30, 9, 0x000000, 0.35).setDepth(19);
    const b = this.add.container(BALL_SPOT.x, BALL_SPOT.y);
    const g = this.add.graphics();
    g.fillStyle(0xf8fbfa, 1);
    g.fillCircle(0, 0, 16);
    g.fillStyle(0x1a2622, 1);
    g.fillCircle(0, 0, 5.5);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      g.fillCircle(Math.cos(a) * 11, Math.sin(a) * 11, 3);
    }
    b.add(g);
    b.setDepth(20);
    this.ball = b;
  }

  private createZoneRings() {
    for (const zone of ZONES) {
      const gfx = this.add.graphics().setDepth(25);
      this.ringGfx.set(zone, gfx);
      const { x, y } = ZONE_CENTER[zone];
      const hit = this.add.circle(x, y, ZONE_RADIUS, 0xffffff, 0.001).setDepth(26).setInteractive({ useHandCursor: true });
      hit.on("pointerover", () => {
        if (this.mode === "none") return;
        this.hover = zone;
        this.refreshRings();
      });
      hit.on("pointerout", () => {
        if (this.hover === zone) this.hover = null;
        this.refreshRings();
      });
      hit.on("pointerdown", () => {
        if (this.mode === "none" || this.busy) return;
        this.onZoneClick?.(zone);
      });
    }
    for (const zone of ZONES) {
      const { x, y } = ZONE_CENTER[zone];
      this.keyHints.push(
        this.add
          .text(x, y + 30, HIT_KEYS[zone], { fontFamily: "sans-serif", fontSize: "13px", color: "#b0c4bc" })
          .setOrigin(0.5)
          .setDepth(27)
          .setVisible(false),
      );
    }
    this.refreshRings();
  }

  private refreshRings() {
    for (const zone of ZONES) {
      const g = this.ringGfx.get(zone)!;
      g.clear();
      const { x, y } = ZONE_CENTER[zone];
      const active = this.mode !== "none";
      const color = this.mode === "dive" ? COLORS.info : COLORS.accent;
      const isSel = this.selected === zone;
      const isHover = this.hover === zone;
      if (!active && !isSel) continue;
      g.lineStyle(isSel ? 5 : 2, isSel ? color : 0xf3f8f5, isSel ? 1 : isHover ? 0.85 : 0.35);
      g.strokeCircle(x, y, ZONE_RADIUS - 8);
      if (isSel) {
        g.fillStyle(color, 0.22);
        g.fillCircle(x, y, ZONE_RADIUS - 8);
        g.lineStyle(2, color, 1);
        g.lineBetween(x - 14, y, x + 14, y);
        g.lineBetween(x, y - 14, x, y + 14);
      }
    }
    // key hints
    this.keyHints.forEach((t) => t.setVisible(this.mode !== "none"));
  }

  // ---------- animation ----------
  private startIdle() {
    this.keeper.setPosition(450, 298).setRotation(0).setScale(1);
    if (this.reducedMotion) return;
    this.idleTween = this.tweens.add({
      targets: this.keeper,
      x: { from: 438, to: 462 },
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }

  private resetActors() {
    this.ball.setPosition(BALL_SPOT.x, BALL_SPOT.y).setScale(1).setAlpha(1).setRotation(0);
    this.ballShadow.setPosition(BALL_SPOT.x, BALL_SPOT.y + 16).setAlpha(1).setScale(1);
    this.striker.setPosition(372, 604).setAlpha(1);
    this.kickLeg.setRotation(0);
    this.net.setScale(1).setPosition(0, 0);
    this.startIdle();
  }

  private ballEnd(args: PlayKickArgs): { x: number; y: number; scale: number } {
    const c = ZONE_CENTER[args.zone];
    if (args.outcome === "miss") {
      if (args.zone === "C" || args.zone === "TL" || args.zone === "TR") {
        const dx = args.zone === "TL" ? -20 : args.zone === "TR" ? 20 : 8;
        return { x: c.x + dx, y: GOAL.top - 38, scale: 0.5 };
      }
      return { x: args.zone === "BL" ? GOAL.left - 38 : GOAL.right + 38, y: c.y - 6, scale: 0.5 };
    }
    return { x: c.x, y: c.y, scale: 0.5 };
  }

  private async runKick(args: PlayKickArgs) {
    const start = { x: BALL_SPOT.x, y: BALL_SPOT.y };
    const end = this.ballEnd(args);
    const flight = this.ms(FLIGHT_MS[args.power]);

    // run-up and kick
    sfx.whistle();
    await this.tweenTo({ targets: this.striker, x: 420, y: 570, duration: this.ms(380), ease: "Sine.easeIn" });
    this.tweens.add({ targets: this.kickLeg, rotation: -0.9, duration: this.ms(90), yoyo: true });
    await this.wait(this.ms(70));
    sfx.kick();

    // keeper reads the shot slightly late
    const kz = args.keeperZone;
    const kc = ZONE_CENTER[kz ?? "C"];
    const left = kc.x < 450 ? -1 : kc.x > 450 ? 1 : 0;
    const low = kz === "BL" || kz === "BR";
    const dive: Promise<void> = kz === null ? Promise.resolve() : this.tweenTo({
      targets: this.keeper,
      x: kc.x,
      y: kc.y + (kz === "C" ? 30 : low ? 28 : 8),
      rotation: left * (low ? 1.4 : 1.0),
      scaleY: kz === "C" ? 1.08 : 1,
      delay: this.ms(130),
      duration: this.ms(Math.max(300, flight * 0.8)),
      ease: "Cubic.easeOut",
    });

    const p = { t: 0 };
    const arc = ARC_PX[args.power];
    const ballTravel = this.tweenTo({
      targets: p,
      t: 1,
      duration: flight,
      ease: "Sine.easeIn",
      onUpdate: () => {
        const x = Phaser.Math.Linear(start.x, end.x, p.t);
        const groundY = Phaser.Math.Linear(start.y, end.y, p.t);
        const y = groundY - Math.sin(p.t * Math.PI) * arc;
        const s = Phaser.Math.Linear(1, end.scale, p.t);
        this.ball.setPosition(x, y).setScale(s).setRotation(p.t * 9);
        this.ballShadow.setPosition(x, Math.max(groundY + 16 * s, GOAL.bottom + 4)).setScale(s).setAlpha(1 - p.t * 0.6);
      },
    });
    await Promise.all([ballTravel, dive]);

    await this.resolveVisual(args, end);
  }

  private async resolveVisual(args: PlayKickArgs, end: { x: number; y: number }) {
    if (args.outcome === "goal") {
      sfx.net();
      this.netRipple(end.x, end.y);
      await this.tweenTo({ targets: this.ball, y: GOAL.bottom - 24, scale: 0.42, duration: this.ms(320), ease: "Bounce.easeOut" });
      await this.wait(this.ms(420));
    } else if (args.outcome === "save") {
      sfx.save();
      const away = end.x < 450 ? -1 : end.x > 450 ? 1 : 0.6;
      this.tweens.add({ targets: this.ball, x: end.x + away * 90, y: GOAL.bottom + 40, scale: 0.7, rotation: 14, duration: this.ms(380), ease: "Cubic.easeOut" });
      await this.wait(this.ms(620));
    } else {
      sfx.miss();
      this.tweens.add({ targets: this.ball, x: end.x + (end.x < 450 ? -60 : 60), y: end.y - 40, alpha: 0, duration: this.ms(450) });
      await this.wait(this.ms(620));
    }
  }

  private netRipple(x: number, y: number) {
    const ring = this.add.circle(x, y, 8, 0xffffff, 0).setStrokeStyle(3, COLORS.goal, 0.9).setDepth(22);
    this.tweens.add({ targets: ring, scale: 6, alpha: 0, duration: this.ms(520), ease: "Cubic.easeOut", onComplete: () => ring.destroy() });
    if (!this.reducedMotion) {
      this.tweens.add({ targets: this.net, scaleX: 1.025, scaleY: 1.03, x: -8, y: -4, duration: 110, yoyo: true, repeat: 2 });
      this.cameras.main.shake(120, 0.0025);
    }
  }
}
