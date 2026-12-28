import Phaser from 'phaser';
import enemyData from '../data/enemies.json';
import playerData from '../data/player.json';
import room from '../data/room.json';
import spells from '../data/spells.json';
import { Controls, JOYSTICK_RADIUS } from '../input/controls';
import { measureLayout, type Button, type Layout } from '../input/layout';
import { needsTurning } from '../input/screen';
import { moveAlong, rectCorners, type Vec } from '../logic/geometry';
import { createWorld, stepWorld, type GameEvent, type World } from '../logic/world';

const STEP = 1 / 60;
const COLOUR = {
  floor: 0x2b2f3a, grid: 0x343947, edge: 0x5b6275,
  player: 0x4fd1c5, staff: 0xf6e7c1, enemy: 0xe5565b, warning: 0xffd166,
  shot: 0xff9f5a, stone: 0xb59a7a, stoneEdge: 0x7d6750, ui: 0xffffff, lost: 0x454b5c,
};

interface Shard {
  pos: Vec;
  angle: number;
  speed: number;
  life: number;
  size: number;
  colour: number;
}

/** Draws the world and feeds it input. Holds no game rules. */
export class RoomScene extends Phaser.Scene {
  private world: World = createWorld();
  private layout: Layout = measureLayout();
  private controls = new Controls(() => this.layout);
  private leftover = 0;
  private shards: Shard[] = [];
  private enemyFlash = 0;

  private roomArt!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private strikeLabel!: Phaser.GameObjects.Text;
  private wallLabel!: Phaser.GameObjects.Text;

  constructor() {
    super('room');
  }

  create() {
    this.roomArt = this.add.graphics();
    this.ui = this.add.graphics();
    const label = (text: string) =>
      this.add.text(0, 0, text, { fontFamily: 'system-ui, sans-serif', color: '#ffffff' })
        .setOrigin(0.5);
    this.banner = label('').setFontStyle('bold');
    this.hint = label('WASD move  ·  Space strike  ·  E wall').setAlpha(0.6);
    this.strikeLabel = label('Strike');
    this.wallLabel = label('Wall');

    this.arrange();
    this.scale.on(Phaser.Scale.Events.RESIZE, () => this.arrange());
    if (import.meta.env.DEV) Object.assign(window, { battlemage: this });
  }

  update(_time: number, delta: number) {
    if (needsTurning()) {
      this.controls.clear();
      return;
    }
    const seconds = Math.min(delta / 1000, 0.1);
    this.leftover += seconds;
    while (this.leftover >= STEP) {
      this.leftover -= STEP;
      stepWorld(this.world, [this.controls.read()], STEP);
      this.world.events.forEach((event) => this.react(event));
    }
    this.moveShards(seconds);
    this.drawRoom();
    this.drawUi();
  }

  /** Fits the room to the screen. Everything is drawn in real device pixels. */
  private arrange() {
    this.layout = measureLayout();
    const { width, height, safe } = this.layout;
    const ratio = this.scale.width / width;
    const freeWidth = width - safe.left - safe.right;
    const freeHeight = height - safe.top - safe.bottom;
    const fit = Math.min(freeWidth / room.width, freeHeight / room.height);
    const left = safe.left + (freeWidth - room.width * fit) / 2;
    const top = safe.top + (freeHeight - room.height * fit) / 2;

    this.roomArt.setPosition(left * ratio, top * ratio).setScale(fit * ratio);
    this.ui.setScale(ratio);
    const put = (text: Phaser.GameObjects.Text, x: number, y: number, size: number) =>
      text.setPosition(x * ratio, y * ratio).setFontSize(Math.round(size * ratio));
    put(this.banner, left + (room.width * fit) / 2, top + (room.height * fit) / 2, 40);
    put(this.hint, left + (room.width * fit) / 2, top + room.height * fit - 20, 15);
    put(this.strikeLabel, this.layout.strike.x, this.layout.strike.y, 17);
    put(this.wallLabel, this.layout.wall.x, this.layout.wall.y, 15);
  }

  private react({ type, pos }: GameEvent) {
    if (type === 'wallBroke') this.burst(pos, COLOUR.stone, 16, 240);
    if (type === 'shotBlocked') this.burst(pos, COLOUR.shot, 6, 130);
    if (type === 'wallLaunched') this.burst(pos, COLOUR.stone, 5, 110);
    if (type === 'playerHit') {
      this.burst(pos, COLOUR.player, 8, 160);
      this.cameras.main.shake(140, 0.006);
    }
    if (type === 'enemyHit') {
      this.burst(pos, COLOUR.enemy, 8, 160);
      this.enemyFlash = 0.12;
    }
  }

  private burst(pos: Vec, colour: number, count: number, speed: number) {
    for (let i = 0; i < count; i++) {
      this.shards.push({
        pos: { ...pos },
        angle: Math.random() * Math.PI * 2,
        speed: speed * (0.4 + Math.random() * 0.6),
        life: 0.25 + Math.random() * 0.25,
        size: 4 + Math.random() * 6,
        colour,
      });
    }
  }

  private moveShards(seconds: number) {
    this.enemyFlash = Math.max(0, this.enemyFlash - seconds);
    for (const shard of this.shards) {
      shard.pos = moveAlong(shard.pos, shard.angle, shard.speed * seconds);
      shard.life -= seconds;
    }
    this.shards = this.shards.filter((s) => s.life > 0);
  }

  private drawRoom() {
    const g = this.roomArt.clear();
    const { players, enemies, walls, shots } = this.world;

    g.fillStyle(COLOUR.floor).fillRect(0, 0, room.width, room.height);
    g.lineStyle(2, COLOUR.grid);
    for (let x = 60; x < room.width; x += 60) g.lineBetween(x, 0, x, room.height);
    for (let y = 60; y < room.height; y += 60) g.lineBetween(0, y, room.width, y);
    g.lineStyle(6, COLOUR.edge).strokeRect(3, 3, room.width - 6, room.height - 6);

    for (const wall of walls) {
      const corners = rectCorners(wall) as Phaser.Math.Vector2[];
      g.fillStyle(COLOUR.stone).fillPoints(corners, true);
      g.lineStyle(4, wall.flying ? COLOUR.staff : COLOUR.stoneEdge).strokePoints(corners, true, true);
    }

    for (const enemy of enemies) {
      const stats = enemyData[enemy.kind];
      g.fillStyle(this.enemyFlash > 0 ? 0xffffff : COLOUR.enemy);
      g.fillPoints(
        [0, 2.4, -2.4].map((turn) =>
          moveAlong(enemy.pos, enemy.facing + turn, stats.radius * 1.25)) as Phaser.Math.Vector2[],
        true,
      );
      if (enemy.shotTimer < stats.windup) {
        const charge = 1 - enemy.shotTimer / stats.windup;
        g.lineStyle(4, COLOUR.warning).strokeCircle(
          enemy.pos.x, enemy.pos.y, stats.radius + 6 + 14 * (1 - charge));
      }
      this.drawHearts(g, enemy.pos, stats.radius, enemy.hp, stats.hp, COLOUR.enemy);
    }

    for (const player of players) {
      if (player.hp <= 0) continue;
      const { x, y } = player.pos;
      const blink = player.invulnerable > 0 && Math.floor(player.invulnerable * 12) % 2 === 0;
      // The staff sweeps across the front of the player during a strike.
      const swing = player.swing / spells.staffStrike.swingTime;
      const staff = player.facing + (swing > 0 ? (0.5 - swing) * 2 : 0.6);
      const tip = moveAlong(player.pos, staff, swing > 0 ? spells.staffStrike.reach : 34);
      g.lineStyle(6, COLOUR.staff).lineBetween(x, y, tip.x, tip.y);
      g.fillStyle(COLOUR.player, blink ? 0.35 : 1).fillCircle(x, y, playerData.radius);
      const eye = moveAlong(player.pos, player.facing, playerData.radius * 0.55);
      g.fillStyle(COLOUR.floor).fillCircle(eye.x, eye.y, 4);
      this.drawHearts(g, player.pos, playerData.radius, player.hp, playerData.hp, COLOUR.player);
    }

    g.fillStyle(COLOUR.shot);
    for (const shot of shots) g.fillCircle(shot.pos.x, shot.pos.y, shot.radius);
    for (const s of this.shards) {
      g.fillStyle(s.colour, Math.min(1, s.life * 4));
      g.fillRect(s.pos.x - s.size / 2, s.pos.y - s.size / 2, s.size, s.size);
    }
  }

  private drawHearts(
    g: Phaser.GameObjects.Graphics, at: Vec, radius: number, hp: number, max: number, colour: number,
  ) {
    for (let i = 0; i < max; i++) {
      g.fillStyle(i < hp ? colour : COLOUR.lost);
      g.fillRect(at.x + (i - max / 2) * 11 + 1, at.y - radius - 20, 9, 6);
    }
  }

  private drawUi() {
    const g = this.ui.clear();
    const { phase, players } = this.world;
    this.banner.setText({ playing: '', won: 'You win!', lost: 'Defeated' }[phase]);

    const touch = this.controls.touchMode;
    this.hint.setVisible(!touch);
    this.strikeLabel.setVisible(touch);
    this.wallLabel.setVisible(touch);
    if (!touch) return;

    const stick = this.controls.joystick();
    if (stick) {
      g.fillStyle(COLOUR.ui, 0.12).fillCircle(stick.base.x, stick.base.y, JOYSTICK_RADIUS);
      g.fillStyle(COLOUR.ui, 0.4).fillCircle(stick.knob.x, stick.knob.y, 24);
    }
    const button = (b: Button, held: boolean, waiting: number) => {
      g.fillStyle(COLOUR.ui, held ? 0.4 : 0.16).fillCircle(b.x, b.y, b.radius);
      g.lineStyle(3, COLOUR.ui, waiting > 0 ? 0.2 : 0.7).strokeCircle(b.x, b.y, b.radius);
      if (waiting <= 0) return;
      const start = -Math.PI / 2;
      g.lineStyle(4, COLOUR.stone).beginPath();
      g.arc(b.x, b.y, b.radius, start, start + (1 - waiting) * Math.PI * 2).strokePath();
    };
    const wait = players[0].wallCooldown / spells.stoneWall.cooldown;
    button(this.layout.strike, this.controls.isHeld('strike'), 0);
    button(this.layout.wall, this.controls.isHeld('wall'), wait);
    this.wallLabel.setAlpha(wait > 0 ? 0.4 : 1);
  }
}
