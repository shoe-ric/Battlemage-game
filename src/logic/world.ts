import enemyData from '../data/enemies.json';
import playerData from '../data/player.json';
import room from '../data/room.json';
import spells from '../data/spells.json';
import {
  angleDifference, angleTo, clamp, distance, distanceToRect, moveAlong, nearestOnRect, pushOutOfRect,
  type Rect, type Vec,
} from './geometry';

export type EnemyKind = keyof typeof enemyData;

/** An action's aim in radians, or 'auto' for a quick tap that lets the game choose. */
export type Aim = number | 'auto';

export interface PlayerInput {
  /** Direction and strength; length is at most 1. */
  move: Vec;
  strike?: Aim;
  wall?: Aim;
  dodge?: Aim;
}

export interface Player {
  id: number;
  pos: Vec;
  facing: number;
  hp: number;
  strikeCooldown: number;
  swing: number;
  swingAngle: number;
  /** Seconds of dash left; nothing can hurt the player until it ends. */
  dash: number;
  dashAngle: number;
  dodgeCooldown: number;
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
  /** Seconds left of the flash after being hurt. */
  hurt: number;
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
  enemyCount: number;
  players: Player[];
  enemies: Enemy[];
  walls: Wall[];
  shots: Shot[];
  events: GameEvent[];
}

export function createWorld(enemyCount = 1): World {
  return {
    phase: 'playing',
    phaseTime: 0,
    enemyCount,
    players: room.playerStarts.map((start, id) => ({
      id,
      pos: { ...start },
      facing: 0,
      hp: playerData.hp,
      strikeCooldown: 0,
      swing: 0,
      swingAngle: 0,
      dash: 0,
      dashAngle: 0,
      dodgeCooldown: 0,
      wallCooldown: 0,
      invulnerable: 0,
    })),
    enemies: Array.from({ length: enemyCount }, (_, i) => createEnemy(i)),
    walls: [],
    shots: [],
    events: [],
  };
}

function createEnemy(index: number): Enemy {
  const kind = room.enemyKind as EnemyKind;
  const stats = enemyData[kind];
  const { x, y, rows, rowGap, columns, columnGap } = room.enemySpawn;
  // Rows fill from the middle outwards: 0, 1, -1, 2, -2.
  const row = index % rows;
  const offset = Math.ceil(row / 2) * (row % 2 === 1 ? 1 : -1);
  const column = Math.floor(index / rows) % columns;
  return {
    kind,
    pos: { x: x + column * columnGap, y: y + offset * rowGap },
    facing: Math.PI,
    hp: stats.hp,
    // Staggered, so a group does not fire as one volley.
    shotTimer: stats.firstShotDelay + ((index * room.firstShotStagger) % stats.shotInterval),
    strafeTimer: stats.strafeTime,
    strafeSide: index % 2 === 0 ? 1 : -1,
    hurt: 0,
  };
}

/** Starts the room again, keeping the same object. */
export function restartWorld(world: World, enemyCount: number): void {
  Object.assign(world, createWorld(enemyCount));
}

/** Advances the game by dt seconds. inputs[i] belongs to players[i]. */
export function stepWorld(world: World, inputs: PlayerInput[], dt: number): void {
  world.events = [];
  world.phaseTime += dt;
  if (world.phase !== 'playing') {
    // A win waits for the player to choose what comes next.
    if (world.phase === 'lost' && world.phaseTime >= room.restartDelay) {
      restartWorld(world, world.enemyCount);
    }
    return;
  }

  world.players.forEach((player, i) => {
    if (player.hp > 0 && inputs[i]) stepPlayer(world, player, inputs[i], dt);
  });
  for (const enemy of world.enemies) stepEnemy(world, enemy, dt);
  separateEnemies(world);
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

  player.dodgeCooldown = Math.max(0, player.dodgeCooldown - dt);
  player.dash = Math.max(0, player.dash - dt);

  const push = Math.min(1, Math.hypot(input.move.x, input.move.y));
  if (push > 0) player.facing = Math.atan2(input.move.y, input.move.x);

  if (input.dodge !== undefined && player.dodgeCooldown === 0) {
    player.dash = playerData.dodge.time;
    player.dashAngle = input.dodge === 'auto' ? player.facing : input.dodge;
    player.dodgeCooldown = playerData.dodge.cooldown;
  }
  if (player.dash > 0) {
    player.facing = player.dashAngle;
    player.pos = moveAlong(player.pos, player.dashAngle, playerData.dodge.speed * dt);
  } else if (push > 0) {
    player.pos = moveAlong(player.pos, player.facing, playerData.speed * push * dt);
  }
  player.pos = keepClear(world, player.pos, playerData.radius);

  if (input.wall !== undefined && player.wallCooldown === 0) placeWall(world, player, input.wall);
  if (input.strike !== undefined && player.strikeCooldown === 0) strike(world, player, input.strike);
}

/** Where a wall would stand if this player placed it now. */
export function wallPlacement(player: Player, aim: Aim): Rect {
  const { width, thickness, placeDistance } = spells.stoneWall;
  const angle = aim === 'auto' ? player.facing : aim;
  // Keep the whole wall inside the room, whatever its angle.
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  const halfX = (c * thickness + s * width) / 2;
  const halfY = (s * thickness + c * width) / 2;
  const at = moveAlong(player.pos, angle, placeDistance);
  return {
    pos: {
      x: clamp(at.x, halfX, room.width - halfX),
      y: clamp(at.y, halfY, room.height - halfY),
    },
    angle,
    width,
    thickness,
  };
}

function placeWall(world: World, player: Player, aim: Aim) {
  // Each player has one standing wall; a new one replaces it.
  world.walls = world.walls.filter((w) => w.flying || w.owner !== player.id);
  world.walls.push({ ...wallPlacement(player, aim), owner: player.id, flying: false });
  player.wallCooldown = spells.stoneWall.cooldown;
}

/**
 * Hits the nearest standing wall or enemy in reach, or swings at the air.
 * An aimed strike only hits things on that side, and sends walls that way.
 */
function strike(world: World, player: Player, aim: Aim) {
  const { reach, arcDegrees, damage, cooldown, swingTime } = spells.staffStrike;
  const inArc = (target: Vec) =>
    aim === 'auto'
    || angleDifference(angleTo(player.pos, target), aim) <= (arcDegrees * Math.PI) / 360;
  player.strikeCooldown = cooldown;
  player.swing = swingTime;
  player.swingAngle = aim === 'auto' ? player.facing : aim;

  let nearest = reach;
  let hit: (() => void) | undefined;
  for (const wall of world.walls) {
    const d = distanceToRect(player.pos, wall);
    if (wall.flying || d > nearest) continue;
    if (!inArc(wall.pos) && !inArc(nearestOnRect(player.pos, wall))) continue;
    nearest = d;
    hit = () => launchWall(world, player, wall, aim);
  }
  for (const enemy of world.enemies) {
    const d = distance(player.pos, enemy.pos) - enemyData[enemy.kind].radius;
    if (d > nearest || !inArc(enemy.pos)) continue;
    nearest = d;
    hit = () => {
      player.swingAngle = angleTo(player.pos, enemy.pos);
      hurtEnemy(world, enemy, damage);
    };
  }
  hit?.();
}

function launchWall(world: World, player: Player, wall: Wall, aim: Aim) {
  let angle = aim === 'auto' ? angleTo(player.pos, wall.pos) : aim;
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
  player.swingAngle = angle;
  world.events.push({ type: 'wallLaunched', pos: { ...wall.pos } });
}

function stepEnemy(world: World, enemy: Enemy, dt: number) {
  enemy.hurt = Math.max(0, enemy.hurt - dt);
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

/** Nudges overlapping enemies apart so a group does not merge into one. */
function separateEnemies(world: World) {
  world.enemies.forEach((a, i) => {
    for (const b of world.enemies.slice(i + 1)) {
      const overlap = enemyData[a.kind].radius + enemyData[b.kind].radius - distance(a.pos, b.pos);
      if (overlap <= 0) continue;
      const angle = angleTo(a.pos, b.pos);
      a.pos = keepClear(world, moveAlong(a.pos, angle, -overlap / 2), enemyData[a.kind].radius);
      b.pos = keepClear(world, moveAlong(b.pos, angle, overlap / 2), enemyData[b.kind].radius);
    }
  });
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
      (p) => p.hp > 0 && p.dash === 0 && distance(p.pos, shot.pos) < playerData.radius + shot.radius,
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
  enemy.hurt = 0.12;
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
