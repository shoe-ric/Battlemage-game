# Battlemage game design brief

A top-down roguelike where one or two budding battlemages fight through rooms and bosses, learning and combining elements. It is one game that grows: short solo runs on phone, then a longer couch co-op journey on PC. There is no online play.

## Core loop and controls

Clear a room, pick 1 of 3 rewards (new spell, upgrade or passive), and move on to the boss. Staff hits build energy and spells spend it. Each mage carries up to four active spells.

- **Controller:** left stick moves, right stick aims, right trigger strikes, four buttons cast.
- **Touch:** left thumb moves, strikes auto-aim, spell buttons can be dragged to aim.

## Elements and co-op

Earth comes first; story bosses unlock the rest. Earth blocks and controls space, water slows and heals, fire deals damage, and air moves and knocks back.

| Earth move | Effect |
| --- | --- |
| Staff strike | Basic melee; builds energy |
| Stone wall | Blocks shots; strike it to launch it at enemies |
| Tremor | Short-range stun |
| Stone skin | Absorbs one hit |

In co-op, both mages share one screen, revive each other and choose their own rewards. Two players face more enemies, not tougher ones. Elements combine: fire on a stone wall makes a lava barrier.

## Prototype: build this first

The prototype answers one question: is earth combat fun with plain coloured shapes?

- One room that fits on screen, with three short waves
- The four earth moves above
- Two enemies: one shoots, one charges
- One “pick 1 of 3” screen between waves
- Touch and controller input, then a second player
- **Not yet:** story, shop, saving, other elements, bosses, final art or sound

## Technical rules

- Phaser and TypeScript, playable in phone and PC browsers
- Code on GitHub, with each build published to a web link
- Spell and enemy stats in data files, not code
- Game logic separate from graphics and input
- Players stored as a list, even when there is only one

## After the prototype

1. **Short game:** 15–20 minute runs, two elements, about six enemies, two bosses.
2. **Longer journey:** story, all four elements and more stages on PC.
