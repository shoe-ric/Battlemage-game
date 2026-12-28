import enemyData from '../data/enemies.json';
import playerData from '../data/player.json';
import room from '../data/room.json';
import spells from '../data/spells.json';
import {
  angleDifference, angleTo, clamp, distance, distanceToRect, moveAlong, pushOutOfRect,
  type Rect, type Vec,
} from './geometry';

export type EnemyKind = keyof typeof enemyData;

export interface PlayerInput {
  /** Direction and strength; length is at most 1. */
  move: Vec;
  strike: boolean;
  wall: boolean;
}

export interface Player {
  id: number;
  pos: Vec;
  facing: number;
  hp: number;
  strikeCooldown: number;
  swing: number;
  wallCooldown: number;
  invulnerable: number;
}

export interface Enemy {
  kind: EnemyKind;
  pos: Vec;
  facing: number;
  hp: number;
  shotTimer: number;
  strafeTimer: number;
  strafeSide: 1 | -1;
}

export interface Wall extends Rect {
  owner: number;
  flying: boolean;
}

export interface Shot {
  pos: Vec;
  angle: number;
  speed: number;
  radius: number;
  damage: number;
}

/** Things that happened this step, for the graphics to react to. */
export interface GameEvent {
  type: 'wallBroke' | 'shotBlocked' | 'playerHit' | 'enemyHit' | 'wallLaunched';
  pos: Vec;
}

export interface World {
  phase: 'playing' | 'won' | 'lost';
  phaseTime: number;
  players: Player[];
  enemies: Enemy[];
  walls: Wall[];
  shots: Shot[];
  events: GameEvent[];
}

export function createWorld(): World {
  return {
    phase: 'playing',
    phaseTime: 0,
    players: room.playerStarts.map((start, id) => ({
      id,
      pos: { ...start },
      facing: 0,
      hp: playerData.hp,
      strikeCooldown: 0,
      swing: 0,
      wallCooldown: 0,
      invulnerable: 0,
    })),
    enemies: room.enemies.map(({ kind, x, y }) => {
      const stats = enemyData[kind as EnemyKind];
      return {
        kind: kind as EnemyKind,
        pos: { x, y },
        facing: Math.PI,
        hp: stats.hp,
        shotTimer: stats.firstShotDelay,
        strafeTimer: stats.strafeTime,
        strafeSide: 1,
      };
    }),
    walls: [],
    shots: [],
    events: [],
  };
}

/** Advances the game by dt seconds. inputs[i] belongs to players[i]. */
export function stepWorld(world: World, inputs: PlayerInput[], dt: number): void {
  world.events = [];
  world.phaseTime += dt;
  if (world.phase !== 'playing') {
    if (world.phaseTime >= room.restartDelay) Object.assign(world, createWorld());
    return;
  }

  world.players.forEach((player, i) => {
    if (player.hp > 0 && inputs[i]) stepPlayer(world, player, inputs[i], dt);
  });
  for (const enemy of world.enemies) stepEnemy(world, enemy, dt);
  stepWalls(world, dt);
  stepShots(world, dt);

  world.enemies = world.enemies.filter((e) => e.hp > 0);
  if (world.players.every((p) => p.hp <= 0)) endRoom(world, 'lost');
  else if (world.enemies.length === 0) endRoom(world, 'won');
}

function endRoom(world: World, phase: 'won' | 'lost') {
  world.phase = phase;
  world.phaseTime = 0;
}

function stepPlayer(world: World, player: Player, input: PlayerInput, dt: number) {
  player.strikeCooldown = Math.max(0, player.strikeCooldown - dt);
  player.swing = Math.max(0, player.swing - dt);
  player.wallCooldown = Math.max(0, player.wallCooldown - dt);
  player.invulnerable = Math.max(0, player.invulnerable - dt);

  const push = Math.min(1, Math.hypot(input.move.x, input.move.y));
  if (push > 0) {
    player.facing = Math.atan2(input.move.y, input.move.x);
    player.pos = moveAlong(player.pos, player.facing, playerData.speed * push * dt);
  }
  player.pos = keepClear(world, player.pos, playerData.radius);

  if (input.wall && player.wallCooldown === 0) placeWall(world, player);
  if (input.strike && player.strikeCooldown === 0) strike(world, player);
}

function placeWall(world: World, player: Player) {
  const { width, thickness, placeDistance, cooldown } = spells.stoneWall;
  // Keep the whole wall inside the room, whatever its angle.
  const c = Math.abs(Math.cos(player.facing));
  const s = Math.abs(Math.sin(player.facing));
  const halfX = (c * thickness + s * width) / 2;
  const halfY = (s * thickness + c * width) / 2;
  const at = moveAlong(player.pos, player.facing, placeDistance);

  // Each player has one standing wall; a new one replaces it.
  world.walls = world.walls.filter((w) => w.flying || w.owner !== player.id);
  world.walls.push({
    owner: player.id,
    flying: false,
    pos: {
      x: clamp(at.x, halfX, room.width - halfX),
      y: clamp(at.y, halfY, room.height - halfY),
    },
    angle: player.facing,
    width,
    thickness,
  });
  player.wallCooldown = cooldown;
}

/** Hits the nearest standing wall or enemy in reach, or swings at the air. */
function strike(world: World, player: Player) {
  const { reach, damage, cooldown, swingTime } = spells.staffStrike;
  player.strikeCooldown = cooldown;
  player.swing = swingTime;

  let nearest = reach;
  let hit: (() => void) | undefined;
  for (const wall of world.walls) {
    const d = distanceToRect(player.pos, wall);
    if (wall.flying || d > nearest) continue;
    nearest = d;
    hit = () => launchWall(world, player, wall);
  }
  for (const enemy of world.enemies) {
    const d = distance(player.pos, enemy.pos) - enemyData[enemy.kind].radius;
    if (d > nearest) continue;
    nearest = d;
    hit = () => {
      player.facing = angleTo(player.pos, enemy.pos);
      hurtEnemy(world, enemy, damage);
    };
  }
  hit?.();
}

function launchWall(world: World, player: Player, wall: Wall) {
  let angle = angleTo(player.pos, wall.pos);
  // A small nudge towards an enemy that is already roughly in line.
  let bestError = (spells.stoneWall.aimAssistDegrees * Math.PI) / 180;
  const straight = angle;
  for (const enemy of world.enemies) {
    const toEnemy = angleTo(wall.pos, enemy.pos);
    const error = angleDifference(toEnemy, straight);
    if (error > bestError) continue;
    bestError = error;
    angle = toEnemy;
  }
  wall.flying = true;
  wall.angle = angle;
  player.facing = angle;
  world.events.push({ type: 'wallLaunched', pos: { ...wall.pos } });
}

function stepEnemy(world: World, enemy: Enemy, dt: number) {
  const stats = enemyData[enemy.kind];
  const target = world.players
    .filter((p) => p.hp > 0)
    .sort((a, b) => distance(a.pos, enemy.pos) - distance(b.pos, enemy.pos))[0];
  if (!target) return;
  enemy.facing = angleTo(enemy.pos, target.pos);

  enemy.strafeTimer -= dt;
  if (enemy.strafeTimer <= 0) turnAround(enemy);

  enemy.shotTimer -= dt;
  if (enemy.shotTimer > stats.windup) {
    // Circle the player, drifting in or out to stay at a comfortable range.
    const range = distance(enemy.pos, target.pos);
    const drift = range < stats.minRange ? -1 : range > stats.maxRange ? 1 : 0;
    const heading = enemy.facing + Math.atan2(enemy.strafeSide, drift);
    const wanted = moveAlong(enemy.pos, heading, stats.speed * dt);
    enemy.pos = keepClear(world, wanted, stats.radius);
    if (distance(enemy.pos, wanted) > 0.5) turnAround(enemy);
  } else {
    // Stands still while winding up, which is the player's warning.
    enemy.pos = keepClear(world, enemy.pos, stats.radius);
  }

  if (enemy.shotTimer <= 0) {
    enemy.shotTimer += stats.shotInterval;
    world.shots.push({
      ...stats.shot,
      pos: moveAlong(enemy.pos, enemy.facing, stats.radius),
      angle: enemy.facing,
    });
  }
}

function turnAround(enemy: Enemy) {
  enemy.strafeSide = enemy.strafeSide === 1 ? -1 : 1;
  enemy.strafeTimer = enemyData[enemy.kind].strafeTime;
}

function stepWalls(world: World, dt: number) {
  const { launchSpeed, launchDamage } = spells.stoneWall;
  world.walls = world.walls.filter((wall) => {
    if (!wall.flying) return true;
    wall.pos = moveAlong(wall.pos, wall.angle, launchSpeed * dt);

    const victims = world.enemies.filter(
      (e) => distanceToRect(e.pos, wall) < enemyData[e.kind].radius,
    );
    for (const enemy of victims) hurtEnemy(world, enemy, launchDamage);

    const front = moveAlong(wall.pos, wall.angle, wall.thickness / 2);
    if (victims.length === 0 && insideRoom(front)) return true;
    world.events.push({ type: 'wallBroke', pos: { ...wall.pos } });
    return false;
  });
}

function stepShots(world: World, dt: number) {
  world.shots = world.shots.filter((shot) => {
    shot.pos = moveAlong(shot.pos, shot.angle, shot.speed * dt);
    if (!insideRoom(shot.pos)) return false;

    if (world.walls.some((w) => distanceToRect(shot.pos, w) < shot.radius)) {
      world.events.push({ type: 'shotBlocked', pos: { ...shot.pos } });
      return false;
    }
    const player = world.players.find(
      (p) => p.hp > 0 && distance(p.pos, shot.pos) < playerData.radius + shot.radius,
    );
    if (!player) return true;
    if (player.invulnerable === 0) {
      player.hp -= shot.damage;
      player.invulnerable = playerData.invulnerableTime;
      world.events.push({ type: 'playerHit', pos: { ...player.pos } });
    }
    return false;
  });
}

function hurtEnemy(world: World, enemy: Enemy, damage: number) {
  enemy.hp -= damage;
  world.events.push({ type: 'enemyHit', pos: { ...enemy.pos } });
}

const insideRoom = (p: Vec) => p.x > 0 && p.y > 0 && p.x < room.width && p.y < room.height;

/** Pushes a circle out of standing walls and back inside the room. */
function keepClear(world: World, pos: Vec, radius: number): Vec {
  let p = pos;
  for (const wall of world.walls) if (!wall.flying) p = pushOutOfRect(p, radius, wall);
  return {
    x: clamp(p.x, radius, room.width - radius),
    y: clamp(p.y, radius, room.height - radius),
  };
}
