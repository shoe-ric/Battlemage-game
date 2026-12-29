import enemyData from '../data/enemies.json';
import playerData from '../data/player.json';
import room from '../data/room.json';
import spells from '../data/spells.json';
import { angleTo, clamp, distance, moveAlong, turnBetween, type Vec } from './geometry';

const STONE_RADIUS = spells.stoneWall.stoneRadius;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export type EnemyKind = keyof typeof enemyData;

/** An action's aim in radians, or 'auto' for a quick tap that lets the game choose. */
export type Aim = number | 'auto';

/** A thumb's path round a button: where it began and how far it turned, in radians. */
export interface Swipe {
  start: number;
  sweep: number;
}

export interface PlayerInput {
  /** Direction and strength; length is at most 1. */
  move: Vec;
  strike?: Swipe | 'auto';
  wall?: Swipe | 'auto';
  dodge?: Aim;
}

export interface Player {
  id: number;
  pos: Vec;
  facing: number;
  hp: number;
  strikeCooldown: number;
  strikeCooldownTotal: number;
  /** The last strike and the seconds left of its swing, for drawing. */
  swing: number;
  lastStrike: Strike;
  /** Seconds of dash left. */
  dash: number;
  /** Seconds during which shots pass through: the dash and a moment after. */
  evading: number;
  dashAngle: number;
  dodgeCooldown: number;
  wallCooldown: number;
  /** What wallCooldown started from, since bigger walls take longer. */
  wallCooldownTotal: number;
  /** Stone armour blocks one hit. */
  armour: boolean;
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
  stunned: number;
}

export interface Strike {
  kind: 'auto' | 'straight' | 'crescent' | 'spin';
  /** The way the strike faces, and sends walls. */
  front: number;
  /** The swing runs from here, by this much. Together they are the area it hits. */
  from: number;
  sweep: number;
  reach: number;
}

/** A standing wall: one stone, or a row of them curving round the player. */
export interface Wall {
  owner: number;
  stones: Vec[];
}

/** A stone sent flying by a strike. */
export interface Boulder {
  pos: Vec;
  angle: number;
  damage: number;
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
  type: 'boulderBroke' | 'shotBlocked' | 'playerHit' | 'enemyHit' | 'boulderLaunched' | 'armourBroke';
  pos: Vec;
}

export interface World {
  phase: 'playing' | 'won' | 'lost';
  phaseTime: number;
  enemyCount: number;
  players: Player[];
  enemies: Enemy[];
  walls: Wall[];
  boulders: Boulder[];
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
      strikeCooldownTotal: 1,
      swing: 0,
      lastStrike: readStrike('auto', 0),
      dash: 0,
      evading: 0,
      dashAngle: 0,
      dodgeCooldown: 0,
      wallCooldown: 0,
      wallCooldownTotal: 1,
      armour: false,
      invulnerable: 0,
    })),
    enemies: Array.from({ length: enemyCount }, (_, i) => createEnemy(i)),
    walls: [],
    boulders: [],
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
    stunned: 0,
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
  stepBoulders(world, dt);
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
  player.evading = Math.max(0, player.evading - dt);

  const push = Math.min(1, Math.hypot(input.move.x, input.move.y));
  if (push > 0) player.facing = Math.atan2(input.move.y, input.move.x);

  if (input.dodge !== undefined && player.dodgeCooldown === 0) {
    player.dash = playerData.dodge.time;
    player.evading = playerData.dodge.time + playerData.dodge.safeTimeAfter;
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

  if (input.wall !== undefined && player.wallCooldown === 0) castWall(world, player, input.wall);
  if (input.strike !== undefined && player.strikeCooldown === 0) strike(world, player, input.strike);
}

/** Whether a wall goes far enough round to close up into armour. */
export const makesArmour = (shape: Swipe | 'auto') =>
  shape !== 'auto' && Math.abs(shape.sweep) >= radians(spells.stoneArmour.sweepDegrees);

/** Where the stones would stand if this player placed this wall now. */
export function wallStones(player: Player, shape: Swipe | 'auto'): Vec[] {
  const { start, sweep } = shape === 'auto' ? { start: player.facing, sweep: 0 } : shape;
  const { placeDistance } = spells.stoneWall;
  const extra = Math.round((Math.abs(sweep) * placeDistance) / (STONE_RADIUS * 2));
  return Array.from({ length: extra + 1 }, (_, i) => {
    // A lone boulder goes where the thumb ended up.
    const angle = start + sweep * (extra === 0 ? 1 : i / extra);
    const at = moveAlong(player.pos, angle, placeDistance);
    return {
      x: clamp(at.x, STONE_RADIUS, room.width - STONE_RADIUS),
      y: clamp(at.y, STONE_RADIUS, room.height - STONE_RADIUS),
    };
  });
}

function castWall(world: World, player: Player, shape: Swipe | 'auto') {
  if (makesArmour(shape)) {
    player.armour = true;
    player.wallCooldown = spells.stoneArmour.cooldown;
  } else {
    const { cooldown, cooldownPerExtraStone } = spells.stoneWall;
    const wall = { owner: player.id, stones: wallStones(player, shape) };
    // Each player has one standing wall; a new one replaces it.
    world.walls = world.walls.filter((w) => w.owner !== player.id);
    world.walls.push(wall);
    player.wallCooldown = cooldown + cooldownPerExtraStone * (wall.stones.length - 1);
  }
  player.wallCooldownTotal = player.wallCooldown;
}

/** The armour shatters, stunning every enemy around the player. */
function breakArmour(world: World, player: Player) {
  const { stunRadius, stunTime } = spells.stoneArmour;
  player.armour = false;
  world.events.push({ type: 'armourBroke', pos: { ...player.pos } });
  for (const enemy of world.enemies) {
    if (distance(enemy.pos, player.pos) > stunRadius) continue;
    stunEnemy(enemy, stunTime);
  }
}

function stunEnemy(enemy: Enemy, time: number) {
  enemy.stunned = Math.max(enemy.stunned, time);
  // Interrupts a shot in progress; it has to wind up again afterwards.
  enemy.shotTimer = Math.max(enemy.shotTimer, enemyData[enemy.kind].windup);
}

/** Works out which strike a swipe makes. facing is used by a plain tap. */
export function readStrike(swipe: Swipe | 'auto', facing: number): Strike {
  const { straight, crescent, spin, crescentFromDegrees, spinFromDegrees } = spells.staffStrike;
  const front = swipe === 'auto' ? facing : swipe.start + swipe.sweep;
  const turned = swipe === 'auto' ? 0 : Math.abs(swipe.sweep);
  const side = swipe !== 'auto' && swipe.sweep < 0 ? -1 : 1;

  if (turned > radians(spinFromDegrees)) {
    return { kind: 'spin', front, from: front, sweep: side * Math.PI * 2, reach: spin.reach };
  }
  if (turned >= radians(crescentFromDegrees)) {
    // Starts directly behind and comes round the side the thumb went, past the front.
    const sweep = side * (Math.PI + radians(crescent.pastFrontDegrees));
    return { kind: 'crescent', front, from: front - side * Math.PI, sweep, reach: crescent.reach };
  }
  const arc = radians(straight.arcDegrees);
  return {
    kind: swipe === 'auto' ? 'auto' : 'straight',
    front, from: front - arc / 2, sweep: arc, reach: straight.reach,
  };
}

function strike(world: World, player: Player, swipe: Swipe | 'auto') {
  const { straight, crescent, spin } = spells.staffStrike;
  const made = readStrike(swipe, player.facing);
  const stats = { auto: straight, straight, crescent, spin }[made.kind];
  player.strikeCooldown = player.strikeCooldownTotal = stats.cooldown;
  player.swing = stats.swingTime;
  player.lastStrike = made;

  const inReach = (target: Vec, radius: number) =>
    distance(player.pos, target) - radius <= made.reach
    && (made.kind === 'auto' || made.kind === 'spin'
      || Math.abs(turnBetween(made.from + made.sweep / 2, angleTo(player.pos, target)))
        <= Math.abs(made.sweep) / 2);

  let walls = world.walls.filter((w) => w.stones.some((s) => inReach(s, STONE_RADIUS)));
  let enemies = world.enemies.filter((e) => inReach(e.pos, enemyData[e.kind].radius));

  if (made.kind === 'auto' || made.kind === 'straight') {
    // The small strikes hit only the nearest thing.
    const wallGap = (w: Wall) =>
      Math.min(...w.stones.map((s) => distance(player.pos, s))) - STONE_RADIUS;
    const enemyGap = (e: Enemy) => distance(player.pos, e.pos) - enemyData[e.kind].radius;
    walls = walls.sort((a, b) => wallGap(a) - wallGap(b)).slice(0, 1);
    enemies = enemies.sort((a, b) => enemyGap(a) - enemyGap(b)).slice(0, 1);
    if (walls[0] && enemies[0]) {
      if (enemyGap(enemies[0]) <= wallGap(walls[0])) walls = [];
      else enemies = [];
    }
  }

  const target = enemies[0]?.pos ?? (walls[0] && middleStone(walls[0]));
  if (made.kind === 'auto' && target) {
    // Show the swing going to what it hit.
    player.lastStrike = readStrike({ start: angleTo(player.pos, target), sweep: 0 }, 0);
  }
  for (const wall of walls) launchWall(world, player, wall, made);
  for (const enemy of enemies) {
    hurtEnemy(world, enemy, stats.damage);
    if (made.kind === 'spin') stunEnemy(enemy, spin.stunTime);
  }
}

const middleStone = (wall: Wall) => wall.stones[Math.floor(wall.stones.length / 2)];

/**
 * Splits a wall into its stones and sends them flying: outwards for a spin,
 * otherwise all the same way, so the volley goes where the player expects.
 */
function launchWall(world: World, player: Player, wall: Wall, made: Strike) {
  const { boulderDamage, splitDamage } = spells.stoneWall;
  const middle = middleStone(wall);
  const front = made.kind === 'auto' ? angleTo(player.pos, middle) : made.front;
  const together = assistAim(world, middle, front);
  const damage = wall.stones.length === 1 ? boulderDamage : splitDamage;
  world.walls = world.walls.filter((w) => w !== wall);
  for (const pos of wall.stones) {
    const angle = made.kind === 'spin' ? angleTo(player.pos, pos) : together;
    world.boulders.push({ pos, angle, damage });
    world.events.push({ type: 'boulderLaunched', pos: { ...pos } });
  }
}

/** Nudges a direction towards an enemy that is already almost in line. */
function assistAim(world: World, from: Vec, straight: number): number {
  let bestError = radians(spells.stoneWall.aimAssistDegrees);
  let angle = straight;
  for (const enemy of world.enemies) {
    const toEnemy = angleTo(from, enemy.pos);
    const error = Math.abs(turnBetween(straight, toEnemy));
    if (error > bestError) continue;
    bestError = error;
    angle = toEnemy;
  }
  return angle;
}

function stepEnemy(world: World, enemy: Enemy, dt: number) {
  enemy.hurt = Math.max(0, enemy.hurt - dt);
  const stats = enemyData[enemy.kind];
  if (enemy.stunned > 0) {
    enemy.stunned = Math.max(0, enemy.stunned - dt);
    return;
  }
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

function stepBoulders(world: World, dt: number) {
  world.boulders = world.boulders.filter((boulder) => {
    boulder.pos = moveAlong(boulder.pos, boulder.angle, spells.stoneWall.launchSpeed * dt);
    const victims = world.enemies.filter(
      (e) => distance(e.pos, boulder.pos) < enemyData[e.kind].radius + STONE_RADIUS,
    );
    for (const enemy of victims) hurtEnemy(world, enemy, boulder.damage);

    if (victims.length === 0 && insideRoom(boulder.pos)) return true;
    world.events.push({ type: 'boulderBroke', pos: { ...boulder.pos } });
    return false;
  });
}

function stepShots(world: World, dt: number) {
  world.shots = world.shots.filter((shot) => {
    shot.pos = moveAlong(shot.pos, shot.angle, shot.speed * dt);
    if (!insideRoom(shot.pos)) return false;

    if (stones(world).some((s) => distance(shot.pos, s) < STONE_RADIUS + shot.radius)) {
      world.events.push({ type: 'shotBlocked', pos: { ...shot.pos } });
      return false;
    }
    const player = world.players.find(
      (p) => p.hp > 0 && p.evading === 0 && distance(p.pos, shot.pos) < playerData.radius + shot.radius,
    );
    if (!player) return true;
    if (player.invulnerable > 0) return false;
    player.invulnerable = playerData.invulnerableTime;
    if (player.armour) breakArmour(world, player);
    else {
      player.hp -= shot.damage;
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

/** Every stone that can stop a shot, standing or flying. */
const stones = (world: World) =>
  [...world.walls.flatMap((w) => w.stones), ...world.boulders.map((b) => b.pos)];

const insideRoom = (p: Vec) => p.x > 0 && p.y > 0 && p.x < room.width && p.y < room.height;

/** Pushes a circle out of standing walls and back inside the room. */
function keepClear(world: World, pos: Vec, radius: number): Vec {
  let p = pos;
  for (const stone of world.walls.flatMap((w) => w.stones)) {
    const gap = distance(p, stone);
    if (gap < STONE_RADIUS + radius) p = moveAlong(stone, angleTo(stone, p), STONE_RADIUS + radius);
  }
  return {
    x: clamp(p.x, radius, room.width - radius),
    y: clamp(p.y, radius, room.height - radius),
  };
}
