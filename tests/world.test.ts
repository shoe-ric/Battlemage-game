import { describe, expect, it } from 'vitest';
import enemyData from '../src/data/enemies.json';
import playerData from '../src/data/player.json';
import room from '../src/data/room.json';
import spells from '../src/data/spells.json';
import { createWorld, stepWorld, type PlayerInput, type World } from '../src/logic/world';

const DT = 1 / 60;
const idle: PlayerInput = { move: { x: 0, y: 0 }, strike: false, wall: false };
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
    expect(world.players[0].pos.y).toBeCloseTo(270 - playerData.speed * 0.5, -1);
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
    once(world, { wall: true });
    world.shots.push({ ...enemyData.shooter.shot, pos: { x: 500, y: 270 }, angle: Math.PI });
    run(world, 3);
    expect(world.shots).toHaveLength(0);
    expect(world.players[0].hp).toBe(playerData.hp);
  });

  it('stops the player walking through it', () => {
    const world = quiet();
    once(world, { wall: true });
    const face = world.walls[0].pos.x - spells.stoneWall.thickness / 2;
    run(world, 1, { move: { x: 1, y: 0 } });
    expect(world.players[0].pos.x).toBeLessThanOrEqual(face - playerData.radius + 0.01);
  });

  it('launches when struck, hurts the enemy and breaks', () => {
    const world = quiet();
    once(world, { wall: true });
    once(world, { strike: true });
    expect(world.walls[0].flying).toBe(true);
    run(world, 1.5);
    expect(world.walls).toHaveLength(0);
    expect(world.enemies[0].hp).toBe(enemyData.shooter.hp - spells.stoneWall.launchDamage);
  });

  it('breaks on the edge of the room when it misses', () => {
    const world = quiet();
    once(world, { move: { x: -1, y: 0 }, wall: true });
    once(world, { strike: true });
    run(world, 1);
    expect(world.walls).toHaveLength(0);
    expect(world.enemies[0].hp).toBe(enemyData.shooter.hp);
  });

  it('has a cooldown', () => {
    const world = quiet();
    once(world, { wall: true });
    once(world, { strike: true });
    once(world, { wall: true });
    expect(world.walls).toHaveLength(1);
  });
});

describe('staff strike', () => {
  it('hits a nearby enemy, and beating it wins', () => {
    const world = quiet();
    world.enemies[0].pos = { x: 250, y: 270 };
    world.enemies[0].hp = 1;
    once(world, { strike: true });
    expect(world.phase).toBe('won');
  });

  it('misses an enemy out of reach', () => {
    const world = quiet();
    once(world, { strike: true });
    expect(world.enemies[0].hp).toBe(enemyData.shooter.hp);
  });
});

it('keeps everyone inside the room under random play', () => {
  const world = createWorld();
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let move = { x: 0, y: 0 };
  for (let i = 0; i < 60 * 600; i++) {
    if (i % 20 === 0) move = { x: random() * 2 - 1, y: random() * 2 - 1 };
    once(world, { move, strike: random() < 0.05, wall: random() < 0.05 });
    for (const { pos } of [...world.players, ...world.enemies]) {
      expect(pos.x >= 0 && pos.x <= room.width && pos.y >= 0 && pos.y <= room.height).toBe(true);
    }
  }
});
