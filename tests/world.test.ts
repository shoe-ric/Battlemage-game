import { describe, expect, it } from 'vitest';
import enemyData from '../src/data/enemies.json';
import playerData from '../src/data/player.json';
import room from '../src/data/room.json';
import spells from '../src/data/spells.json';
import { createWorld, restartWorld, stepWorld, wallStones, type PlayerInput, type World } from '../src/logic/world';

const DT = 1 / 60;
const START = room.playerStarts[0];
const idle: PlayerInput = { move: { x: 0, y: 0 } };
const run = (world: World, seconds: number, input: Partial<PlayerInput> = {}) => {
  for (let t = 0; t < seconds; t += DT) stepWorld(world, [{ ...idle, ...input }], DT);
};
const once = (world: World, input: Partial<PlayerInput>) =>
  stepWorld(world, [{ ...idle, ...input }], DT);
/** A world whose enemy never fires. */
const quiet = () => {
  const world = createWorld();
  world.enemies[0].shotTimer = 1e6;
  return world;
};

describe('player', () => {
  it('moves at its speed and stays in the room', () => {
    const world = quiet();
    run(world, 0.5, { move: { x: 0, y: -1 } });
    expect(world.players[0].pos.y).toBeCloseTo(START.y - playerData.speed * 0.5, -1);
    run(world, 5, { move: { x: 0, y: -1 } });
    expect(world.players[0].pos.y).toBe(playerData.radius);
  });

  it('is hurt by a shot, and the room restarts after losing', () => {
    const world = createWorld();
    let lost = false;
    for (let t = 0; t < 30 && !lost; t += DT) {
      once(world, {});
      lost = world.phase === 'lost';
    }
    expect(lost).toBe(true);
    run(world, room.restartDelay + 0.1);
    expect(world.phase).toBe('playing');
    expect(world.players[0].hp).toBe(playerData.hp);
  });
});

describe('stone wall', () => {
  it('blocks shots', () => {
    const world = quiet();
    once(world, { wall: 'auto' });
    world.shots.push({ ...enemyData.shooter.shot, pos: { x: 500, y: START.y }, angle: Math.PI });
    run(world, 3);
    expect(world.shots).toHaveLength(0);
    expect(world.players[0].hp).toBe(playerData.hp);
  });

  it('stops the player walking through it', () => {
    const world = quiet();
    once(world, { wall: 'auto' });
    const face = world.walls[0].stones[0].x - spells.stoneWall.stoneRadius;
    run(world, 1, { move: { x: 1, y: 0 } });
    expect(world.players[0].pos.x).toBeLessThanOrEqual(face - playerData.radius + 0.01);
  });

  it('launches when struck, hurts the enemy and breaks', () => {
    const world = quiet();
    // Moving, at the range enemies like to keep.
    world.enemies[0].pos = { x: START.x + 320, y: START.y };
    once(world, { wall: 'auto' });
    once(world, { strike: 'auto' });
    expect(world.walls).toHaveLength(0);
    expect(world.boulders).toHaveLength(1);
    run(world, 1.5);
    expect(world.boulders).toHaveLength(0);
    expect(world.enemies[0].hp).toBe(enemyData.shooter.hp - spells.stoneWall.boulderDamage);
  });

  it('breaks on the edge of the room when it misses', () => {
    const world = quiet();
    once(world, { move: { x: -1, y: 0 }, wall: 'auto' });
    once(world, { strike: 'auto' });
    run(world, 1);
    expect(world.boulders).toHaveLength(0);
    expect(world.enemies[0].hp).toBe(enemyData.shooter.hp);
  });

  it('has a cooldown', () => {
    const world = quiet();
    once(world, { wall: 'auto' });
    once(world, { strike: 'auto' });
    once(world, { wall: 'auto' });
    expect(world.walls).toHaveLength(0);
  });
});

describe('staff strike', () => {
  it('hits a nearby enemy, and beating it wins', () => {
    const world = quiet();
    world.enemies[0].pos = { x: START.x + 50, y: START.y };
    world.enemies[0].hp = 1;
    once(world, { strike: 'auto' });
    expect(world.phase).toBe('won');
  });

  it('misses an enemy out of reach', () => {
    const world = quiet();
    once(world, { strike: 'auto' });
    expect(world.enemies[0].hp).toBe(enemyData.shooter.hp);
  });
});

it('keeps everyone inside the room under random play', () => {
  const world = createWorld(6);
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const maybe = () => (random() < 0.05 ? random() * 7 : undefined);
  const wall = () => (random() < 0.05 ? { start: random() * 7, sweep: random() * 12 - 6 } : undefined);
  let move = { x: 0, y: 0 };
  for (let i = 0; i < 60 * 300; i++) {
    if (world.phase === 'won') restartWorld(world, 6);
    if (i % 20 === 0) move = { x: random() * 2 - 1, y: random() * 2 - 1 };
    once(world, { move, strike: maybe(), wall: wall(), dodge: maybe() });
    for (const { pos } of [...world.players, ...world.enemies]) {
      expect(pos.x >= 0 && pos.x <= room.width && pos.y >= 0 && pos.y <= room.height).toBe(true);
    }
  }
});

describe('aiming', () => {
  const up = -Math.PI / 2;

  it('places the wall on the side it was dragged to', () => {
    const world = quiet();
    once(world, { wall: { start: up, sweep: 0 } });
    expect(world.walls[0].stones[0].x).toBeCloseTo(START.x);
    expect(world.walls[0].stones[0].y).toBeCloseTo(START.y - spells.stoneWall.placeDistance);
  });

  it('launches the wall the way the strike was dragged', () => {
    const world = quiet();
    once(world, { wall: { start: up, sweep: 0 } });
    once(world, { strike: up + 0.5 });
    expect(world.boulders[0].angle).toBeCloseTo(up + 0.5);
  });

  it('does not hit things on the other side', () => {
    const world = quiet();
    once(world, { wall: { start: up, sweep: 0 } });
    once(world, { strike: -up });
    expect(world.walls).toHaveLength(1);
  });
});

describe('dodge', () => {
  it('dashes the way it was dragged, then has to recharge', () => {
    const world = quiet();
    once(world, { dodge: Math.PI / 2 });
    run(world, 0.5);
    const { y } = world.players[0].pos;
    const { speed, time } = playerData.dodge;
    expect(Math.abs(y - START.y - speed * time)).toBeLessThan(speed * DT * 1.5);
    once(world, { dodge: Math.PI / 2 });
    run(world, 0.2);
    expect(world.players[0].pos.y).toBe(y);
  });

  it.each([[0, playerData.hp], [undefined, playerData.hp - 1]])(
    'lets shots pass while dashing (dodge: %s)', (dodge, hp) => {
      const world = quiet();
      const { speed, radius, damage } = enemyData.shooter.shot;
      world.shots.push({
        speed, radius, damage, pos: { x: START.x + 60, y: START.y }, angle: Math.PI,
      });
      once(world, { dodge });
      run(world, 1);
      expect(world.players[0].hp).toBe(hp);
    });
});

describe('winning', () => {
  it('waits for a choice, then starts with the chosen number of enemies', () => {
    const world = quiet();
    world.enemies = [];
    run(world, room.restartDelay * 2);
    expect(world.phase).toBe('won');
    restartWorld(world, world.enemyCount + 1);
    expect(world.phase).toBe('playing');
    expect(world.enemies).toHaveLength(2);
  });

  it('keeps the enemy count after a loss', () => {
    const world = createWorld(3);
    world.players[0].hp = 0;
    run(world, room.restartDelay + 0.1);
    expect(world.phase).toBe('playing');
    expect(world.enemies).toHaveLength(3);
  });

  it('spreads even a big group out inside the room', () => {
    const world = createWorld(20);
    run(world, 1);
    for (const { pos } of world.enemies) {
      expect(pos.x > 0 && pos.x < room.width && pos.y > 0 && pos.y < room.height).toBe(true);
    }
  });
});

describe('curved wall', () => {
  it('gets more stones the further it goes round, all the same distance away', () => {
    const count = (sweep: number) => wallStones(createWorld().players[0], { start: 0, sweep }).length;
    expect([0, 0.2, Math.PI / 2, Math.PI, -Math.PI].map(count)).toEqual([1, 1, 3, 5, 5]);
    for (const stone of wallStones(createWorld().players[0], { start: 1, sweep: 4 })) {
      expect(Math.hypot(stone.x - START.x, stone.y - START.y))
        .toBeCloseTo(spells.stoneWall.placeDistance);
    }
  });

  it('splits into one boulder per stone, flying outwards', () => {
    const world = quiet();
    once(world, { wall: { start: Math.PI / 2, sweep: Math.PI } });
    once(world, { strike: 'auto' });
    expect(world.walls).toHaveLength(0);
    expect(world.boulders).toHaveLength(5);
    const reach = () => world.boulders.map((b) => Math.hypot(b.pos.x - START.x, b.pos.y - START.y));
    const before = reach();
    run(world, 0.1);
    reach().forEach((d, i) => expect(d).toBeGreaterThan(before[i] + 40));
  });

  it('leaves no gap for shots', () => {
    for (let angle = 0; angle < Math.PI; angle += 0.05) {
      const world = quiet();
      once(world, { wall: { start: 0, sweep: Math.PI } });
      const { speed, radius, damage } = enemyData.shooter.shot;
      const pos = { x: START.x + Math.cos(angle) * 150, y: START.y + Math.sin(angle) * 150 };
      world.shots.push({ speed, radius, damage, pos, angle: angle + Math.PI });
      run(world, 1);
      expect(world.players[0].hp).toBe(playerData.hp);
    }
  });
});

describe('stone armour', () => {
  const shoot = (world: World) => {
    const { speed, radius, damage } = enemyData.shooter.shot;
    const { x, y } = world.players[0].pos;
    world.shots.push({ speed, radius, damage, pos: { x: x + 40, y }, angle: Math.PI });
  };

  it('comes from a full circle, blocks one hit and stuns enemies nearby', () => {
    const world = quiet();
    world.enemies.push({ ...world.enemies[0], pos: { x: START.x + 900, y: START.y } });
    world.enemies[0].pos = { x: START.x + 300, y: START.y };
    once(world, { wall: { start: 0, sweep: -2 * Math.PI } });
    expect(world.players[0].armour).toBe(true);
    expect(world.walls).toHaveLength(0);

    shoot(world);
    run(world, 0.2);
    expect(world.players[0].hp).toBe(playerData.hp);
    expect(world.players[0].armour).toBe(false);
    expect(world.enemies[0].stunned).toBeGreaterThan(0);
    expect(world.enemies[1].stunned).toBe(0);
    const still = { ...world.enemies[0].pos };
    run(world, 1);
    expect(world.enemies[0].pos).toEqual(still);

    shoot(world);
    run(world, 0.2);
    expect(world.players[0].hp).toBe(playerData.hp - 1);
  });
});

it.each([[0.25, playerData.hp], [0.6, playerData.hp - 1]])(
  'stays safe for a moment after a dodge (shot arriving at %ss)', (delay, hp) => {
    const world = quiet();
    once(world, { dodge: 0 });
    run(world, delay);
    const { speed, radius, damage } = enemyData.shooter.shot;
    world.shots.push({ speed, radius, damage, pos: { ...world.players[0].pos }, angle: 0 });
    once(world, {});
    expect(world.players[0].hp).toBe(hp);
  });
