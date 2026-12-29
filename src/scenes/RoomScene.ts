import Phaser from 'phaser';
import enemyData from '../data/enemies.json';
import playerData from '../data/player.json';
import room from '../data/room.json';
import spells from '../data/spells.json';
import { Controls, JOYSTICK_RADIUS, type Action } from '../input/controls';
import { measureLayout, type Layout } from '../input/layout';
import { needsTurning } from '../input/screen';
import { WinMenu } from '../input/winMenu';
import { moveAlong, type Vec } from '../logic/geometry';
import {
  createWorld, makesArmour, readStrike, restartWorld, stepWorld, wallStones,
  type GameEvent, type Player, type Strike, type World,
} from '../logic/world';

const STEP = 1 / 60;
const WAVE_TIME = 0.35;
const STONE_RADIUS = spells.stoneWall.stoneRadius;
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
  /** The shockwave left by breaking armour. */
  private wave?: { pos: Vec; age: number };
  private winMenu = new WinMenu(
    () => this.restart(this.world.enemyCount),
    () => this.restart(this.world.enemyCount + 1),
  );

  private roomArt!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  private banner!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private strikeLabel!: Phaser.GameObjects.Text;
  private wallLabel!: Phaser.GameObjects.Text;
  private dodgeLabel!: Phaser.GameObjects.Text;
  private rocksLabel!: Phaser.GameObjects.Text;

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
    this.hint = label('WASD move  ·  Space strike  ·  E wall  ·  Q rock  ·  Shift dodge').setAlpha(0.6);
    this.strikeLabel = label('Strike');
    this.wallLabel = label('Wall');
    this.dodgeLabel = label('Dodge');
    this.rocksLabel = label('Rocks');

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

  private restart(enemyCount: number) {
    this.winMenu.hide();
    this.controls.clear();
    restartWorld(this.world, enemyCount);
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
    put(this.dodgeLabel, this.layout.dodge.x, this.layout.dodge.y, 15);
    put(this.rocksLabel, this.layout.rocks.x, this.layout.rocks.y, 15);
  }

  private react({ type, pos }: GameEvent) {
    if (type === 'boulderBroke') this.burst(pos, COLOUR.stone, 10, 220);
    if (type === 'shotBlocked') this.burst(pos, COLOUR.shot, 6, 130);
    if (type === 'boulderLaunched') this.burst(pos, COLOUR.stone, 3, 110);
    if (type === 'armourBroke') {
      this.burst(pos, COLOUR.stone, 20, 280);
      this.wave = { pos, age: 0 };
      this.cameras.main.shake(180, 0.008);
    }
    if (type === 'playerHit') {
      this.burst(pos, COLOUR.player, 8, 160);
      this.cameras.main.shake(140, 0.006);
    }
    if (type === 'enemyHit') this.burst(pos, COLOUR.enemy, 8, 160);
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
    for (const shard of this.shards) {
      shard.pos = moveAlong(shard.pos, shard.angle, shard.speed * seconds);
      shard.life -= seconds;
    }
    this.shards = this.shards.filter((s) => s.life > 0);
    if (this.wave && (this.wave.age += seconds) > WAVE_TIME) this.wave = undefined;
  }

  private drawRoom() {
    const g = this.roomArt.clear();
    const { players, enemies, walls, boulders, shots } = this.world;

    g.fillStyle(COLOUR.floor).fillRect(0, 0, room.width, room.height);
    g.lineStyle(2, COLOUR.grid);
    for (let x = 60; x < room.width; x += 60) g.lineBetween(x, 0, x, room.height);
    for (let y = 60; y < room.height; y += 60) g.lineBetween(0, y, room.width, y);
    g.lineStyle(6, COLOUR.edge).strokeRect(3, 3, room.width - 6, room.height - 6);

    if (this.world.phase === 'playing') this.drawAim(g, players[0]);

    for (const { stones } of walls) {
      // An edge drawn first, then the fill on top, joins the stones into one wall.
      this.drawStones(g, stones, STONE_RADIUS, COLOUR.stoneEdge);
      this.drawStones(g, stones, STONE_RADIUS - 4, COLOUR.stone);
    }
    for (const { pos } of boulders) {
      this.drawStones(g, [pos], STONE_RADIUS, COLOUR.staff);
      this.drawStones(g, [pos], STONE_RADIUS - 4, COLOUR.stone);
    }
    if (this.wave) {
      const progress = this.wave.age / WAVE_TIME;
      g.lineStyle(8, COLOUR.warning, 1 - progress).strokeCircle(
        this.wave.pos.x, this.wave.pos.y, spells.stoneArmour.stunRadius * progress);
    }

    for (const enemy of enemies) {
      const stats = enemyData[enemy.kind];
      g.fillStyle(enemy.hurt > 0 ? 0xffffff : COLOUR.enemy);
      g.fillPoints(
        [0, 2.4, -2.4].map((turn) =>
          moveAlong(enemy.pos, enemy.facing + turn, stats.radius * 1.25)) as Phaser.Math.Vector2[],
        true,
      );
      if (enemy.stunned > 0) {
        g.fillStyle(COLOUR.warning);
        for (let i = 0; i < 3; i++) {
          const star = moveAlong(enemy.pos, enemy.stunned * 5 + (i * Math.PI * 2) / 3, stats.radius + 8);
          g.fillCircle(star.x, star.y, 5);
        }
      } else if (enemy.shotTimer < stats.windup) {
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
      const { lastStrike } = player;
      const { straight, crescent, spin } = spells.staffStrike;
      const { swingTime } = { auto: straight, straight, crescent, spin }[lastStrike.kind];
      const swinging = player.swing > 0;
      const progress = 1 - player.swing / swingTime;
      if (swinging) this.drawStrikeArea(g, player.pos, lastStrike, progress, 0.35);
      const staff = swinging ? lastStrike.from + lastStrike.sweep * progress : player.facing + 0.6;
      if (player.dash > 0) {
        for (const [back, alpha] of [[48, 0.15], [24, 0.3]]) {
          const ghost = moveAlong(player.pos, player.dashAngle, -back);
          g.fillStyle(COLOUR.player, alpha).fillCircle(ghost.x, ghost.y, playerData.radius);
        }
      }
      const tip = moveAlong(player.pos, staff, swinging ? lastStrike.reach : 34);
      g.lineStyle(6, COLOUR.staff).lineBetween(x, y, tip.x, tip.y);
      g.fillStyle(COLOUR.player, blink ? 0.35 : 1).fillCircle(x, y, playerData.radius);
      const eye = moveAlong(player.pos, player.facing, playerData.radius * 0.55);
      g.fillStyle(COLOUR.floor).fillCircle(eye.x, eye.y, 4);
      if (player.armour) this.drawArmour(g, player.pos, 1);
      if (player.evading > 0) {
        g.lineStyle(3, COLOUR.ui, 0.8).strokeCircle(x, y, playerData.radius + 5);
      }
      this.drawHearts(g, player.pos, playerData.radius, player.hp, playerData.hp, COLOUR.player);
    }

    g.fillStyle(COLOUR.shot);
    for (const shot of shots) g.fillCircle(shot.pos.x, shot.pos.y, shot.radius);
    for (const s of this.shards) {
      g.fillStyle(s.colour, Math.min(1, s.life * 4));
      g.fillRect(s.pos.x - s.size / 2, s.pos.y - s.size / 2, s.size, s.size);
    }
  }

  private drawStones(
    g: Phaser.GameObjects.Graphics, stones: Vec[], radius: number, colour: number,
  ) {
    g.fillStyle(colour).lineStyle(radius * 2, colour);
    stones.forEach((stone, i) => {
      g.fillCircle(stone.x, stone.y, radius);
      if (i > 0) g.lineBetween(stones[i - 1].x, stones[i - 1].y, stone.x, stone.y);
    });
  }

  /** The area a strike hits. progress is how much of the swing has happened. */
  private drawStrikeArea(
    g: Phaser.GameObjects.Graphics, at: Vec, strike: Strike, progress: number, alpha: number,
  ) {
    const steps = 24;
    const edge = Array.from({ length: steps + 1 }, (_, i) =>
      moveAlong(at, strike.from + (strike.sweep * progress * i) / steps, strike.reach));
    g.fillStyle(COLOUR.staff, alpha).fillPoints([at, ...edge] as Phaser.Math.Vector2[], true);
  }

  private drawArmour(g: Phaser.GameObjects.Graphics, at: Vec, alpha: number) {
    g.fillStyle(COLOUR.stone, alpha);
    for (let i = 0; i < 8; i++) {
      const plate = moveAlong(at, (i * Math.PI) / 4, playerData.radius + 5);
      g.fillCircle(plate.x, plate.y, 7);
    }
  }

  /** Shows what each dragged button will do when let go. */
  private drawAim(g: Phaser.GameObjects.Graphics, player: Player) {
    const wall = this.controls.heldSwipe('wall');
    if (wall && player.wallCooldown === 0) {
      if (makesArmour(wall)) this.drawArmour(g, player.pos, 0.6);
      else {
        g.fillStyle(COLOUR.stone, 0.4);
        for (const stone of wallStones(player, wall)) g.fillCircle(stone.x, stone.y, STONE_RADIUS);
      }
    }
    const { x, y } = player.pos;
    const swipe = this.controls.heldSwipe('strike');
    if (swipe && swipe !== 'auto') {
      const strike = readStrike(swipe, player.facing);
      this.drawStrikeArea(g, player.pos, strike, 1, 0.2);
      if (strike.kind === 'crescent') {
        // Points the way that struck walls will fly.
        const base = moveAlong(player.pos, strike.front, strike.reach + 12);
        const tip = moveAlong(base, strike.front, 26);
        g.fillStyle(COLOUR.staff, 0.7).fillPoints([
          tip,
          moveAlong(base, strike.front + Math.PI / 2, 14),
          moveAlong(base, strike.front - Math.PI / 2, 14),
        ] as Phaser.Math.Vector2[], true);
      }
    }
    const dodge = this.controls.held('dodge');
    if (dodge && dodge.aim !== 'auto') {
      const { speed, time } = playerData.dodge;
      const end = moveAlong(player.pos, dodge.aim, speed * time);
      g.lineStyle(4, COLOUR.player, 0.4).lineBetween(x, y, end.x, end.y);
      g.strokeCircle(end.x, end.y, playerData.radius);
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
    if (phase === 'won') this.winMenu.show(this.world.enemyCount);
    this.banner.setText({ playing: '', won: 'You win!', lost: 'Defeated' }[phase]);

    const touch = this.controls.touchMode;
    this.hint.setVisible(!touch);
    this.strikeLabel.setVisible(touch);
    this.wallLabel.setVisible(touch);
    this.dodgeLabel.setVisible(touch);
    this.rocksLabel.setVisible(touch);
    if (!touch) return;

    const stick = this.controls.joystick();
    if (stick) {
      g.fillStyle(COLOUR.ui, 0.12).fillCircle(stick.base.x, stick.base.y, JOYSTICK_RADIUS);
      g.fillStyle(COLOUR.ui, 0.4).fillCircle(stick.knob.x, stick.knob.y, 24);
    }
    const button = (action: Action, label: Phaser.GameObjects.Text, waiting: number) => {
      const b = this.layout[action];
      const held = this.controls.held(action);
      label.setAlpha(waiting > 0 ? 0.4 : 1);
      g.fillStyle(COLOUR.ui, held ? 0.3 : 0.16).fillCircle(b.x, b.y, b.radius);
      if (held && held.aim !== 'auto') {
        g.fillStyle(COLOUR.ui, 0.5).fillCircle(b.x + held.drag.x, b.y + held.drag.y, 18);
      }
      g.lineStyle(3, COLOUR.ui, waiting > 0 ? 0.2 : 0.7).strokeCircle(b.x, b.y, b.radius);
      if (waiting <= 0) return;
      const start = -Math.PI / 2;
      g.lineStyle(4, COLOUR.stone).beginPath();
      g.arc(b.x, b.y, b.radius, start, start + (1 - waiting) * Math.PI * 2).strokePath();
    };
    const player = players[0];
    button('strike', this.strikeLabel, player.strikeCooldown / player.strikeCooldownTotal);
    button('wall', this.wallLabel, player.wallCooldown / player.wallCooldownTotal);
    button('rocks', this.rocksLabel, player.rocksCooldown / player.rocksCooldownTotal);
    button('dodge', this.dodgeLabel, player.dodgeCooldown / playerData.dodge.cooldown);
  }
}
