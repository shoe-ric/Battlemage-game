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
  const swipe = () => (random() < 0.05 ? { start: random() * 7, sweep: random() * 12 - 6 } : undefined);
  let move = { x: 0, y: 0 };
  for (let i = 0; i < 60 * 300; i++) {
    if (world.phase === 'won') restartWorld(world, 6);
    if (i % 20 === 0) move = { x: random() * 2 - 1, y: random() * 2 - 1 };
    once(world, { move, strike: swipe(), wall: swipe(), dodge: maybe(), rocks: i % 100 < 40 ? i / 9 : undefined });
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
    once(world, { strike: { start: up + 0.5, sweep: 0 } });
    expect(world.boulders[0].angle).toBeCloseTo(up + 0.5);
  });

  it('does not hit things on the other side', () => {
    const world = quiet();
    once(world, { wall: { start: up, sweep: 0 } });
    once(world, { strike: { start: -up, sweep: 0 } });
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

  it.each<[string, PlayerInput['strike'], number]>([
    ['tapped', 'auto', Math.PI],
    ['struck straight', { start: 3, sweep: 0 }, 3],
  ])('splits into one boulder per stone, all flying the same way when %s', (_, strike, way) => {
    const world = quiet();
    once(world, { wall: { start: Math.PI / 2, sweep: Math.PI } });
    once(world, { strike });
    expect(world.walls).toHaveLength(0);
    expect(world.boulders).toHaveLength(5);
    for (const b of world.boulders) expect(b.angle).toBeCloseTo(way);
  });

  it('always leaves a gap wide enough to walk out of', () => {
    const almost = ((spells.stoneArmour.sweepDegrees - 0.5) * Math.PI) / 180;
    const world = quiet();
    once(world, { wall: { start: 0, sweep: almost } });
    expect(world.walls).toHaveLength(1);
    const out = almost / 2 + Math.PI;
    run(world, 1, { move: { x: Math.cos(out), y: Math.sin(out) } });
    const { x, y } = world.players[0].pos;
    expect(Math.hypot(x - START.x, y - START.y)).toBeGreaterThan(120);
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

describe('swiped strikes', () => {
  const HALF = Math.PI / 2;
  // Swiping from behind (left), over the top, to the right.
  const overTop = { start: -HALF, sweep: HALF };
  const enemyAt = (angle: number, away = 100) => {
    const world = quiet();
    world.enemies[0].pos = {
      x: START.x + Math.cos(angle) * away, y: START.y + Math.sin(angle) * away,
    };
    return world;
  };
  const damageTo = (angle: number, swipe: { start: number; sweep: number }) => {
    const world = enemyAt(angle);
    once(world, { strike: swipe });
    return enemyData.shooter.hp - world.enemies[0].hp;
  };

  it('a crescent covers behind, the swiped side and the front, but not the other side', () => {
    expect([Math.PI + 0.1, -HALF, 0, 0.6].map((a) => damageTo(a, overTop))).toEqual([1, 1, 1, 1]);
    expect(damageTo(HALF, overTop)).toBe(0);
    // Swiped the other way round, ending at the same front, it covers the other side.
    const underneath = { start: HALF, sweep: -HALF };
    expect(damageTo(HALF, underneath)).toBe(1);
    expect(damageTo(-HALF, underneath)).toBe(0);
  });

  it('a crescent scatters the stones of a wall evenly round the front', () => {
    const world = quiet();
    world.enemies[0].pos = { x: START.x, y: 40 };
    once(world, { wall: { start: -2.5, sweep: 3 } });
    once(world, { strike: overTop });
    const angles = world.boulders.map((b) => b.angle);
    expect(angles).toHaveLength(5);
    expect(angles[2]).toBeCloseTo(0);
    const step = (spells.staffStrike.crescent.scatterDegrees * Math.PI) / 180;
    for (let k = 1; k < 5; k++) expect(angles[k] - angles[k - 1]).toBeCloseTo(step);
  });

  it('more than half a circle hits all round and stuns briefly', () => {
    for (const angle of [0, 1.5, 3, 4.5]) {
      const world = enemyAt(angle);
      once(world, { strike: { start: 0, sweep: Math.PI + 0.1 } });
      expect(world.enemies[0].hp).toBe(enemyData.shooter.hp - 1);
      expect(world.enemies[0].stunned).toBeGreaterThan(0);
      run(world, spells.staffStrike.spin.stunTime + 0.1);
      expect(world.enemies[0].stunned).toBe(0);
    }
  });

  it('a spin sends stones outwards', () => {
    const world = quiet();
    once(world, { wall: { start: HALF, sweep: Math.PI } });
    once(world, { strike: { start: 0, sweep: 4 } });
    const spread = world.boulders.map((b) => b.angle);
    expect(new Set(spread.map((a) => a.toFixed(2))).size).toBe(5);
  });
});

describe('rocks', () => {
  const rocks = (world: World) => world.walls.filter((w) => w.kind === 'rock');
  /** Drags from one angle to another over some steps, then lets go. */
  const drag = (world: World, from: number, to: number, steps: number) => {
    for (let i = 0; i <= steps; i++) once(world, { rocks: from + ((to - from) * i) / steps });
    once(world, {});
  };

  it('appear during the drag, not after it', () => {
    const world = quiet();
    once(world, { rocks: 0 });
    expect(rocks(world)).toHaveLength(1);
    for (let a = 0; a < 1; a += 0.1) once(world, { rocks: a });
    expect(rocks(world)).toHaveLength(2);
  });

  it('stop at five however far the drag goes, even when it is very fast', () => {
    for (const steps of [4, 200]) {
      const world = quiet();
      drag(world, 0, 6, steps);
      expect(rocks(world)).toHaveLength(spells.rocks.max);
    }
  });

  it('recharge by how many were made, then replace the oldest', () => {
    const world = quiet();
    drag(world, 0, 6, 60);
    const first = rocks(world)[0];
    run(world, spells.rocks.cooldownPerRock * 5 - 0.2);
    drag(world, 5, 5, 1);
    expect(rocks(world)).toContain(first);
    run(world, 0.3);
    drag(world, 4.7, 4.7, 1);
    expect(rocks(world)).toHaveLength(5);
    expect(rocks(world)).not.toContain(first);
  });

  it('a tap launches one, a crescent launches all it reaches', () => {
    const world = quiet();
    drag(world, -Math.PI, 0, 60);
    const made = rocks(world).length;
    once(world, { strike: 'auto' });
    expect(world.boulders).toHaveLength(1);
    expect(rocks(world)).toHaveLength(made - 1);
    run(world, 0.5);
    world.boulders = [];
    once(world, { strike: { start: -Math.PI / 2, sweep: Math.PI / 2 } });
    expect(world.boulders).toHaveLength(made - 1);
    expect(rocks(world)).toHaveLength(0);
  });

  it('do not replace a standing wall, or the other way round', () => {
    const world = quiet();
    drag(world, 2, 2, 1);
    once(world, { wall: { start: 0, sweep: 0 } });
    expect(world.walls.map((w) => w.kind)).toEqual(['rock', 'wall']);
  });
});
