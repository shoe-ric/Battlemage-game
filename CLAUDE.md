# Battlemage

Top-down roguelike. Read `DESIGN.md` for the full design and prototype scope.

## Technical rules

- Phaser and TypeScript; must be playable in phone and PC browsers.
- Code lives on GitHub; each build is published to a web link (GitHub Pages).
- Spell and enemy stats go in data files, not code.
- Keep game logic separate from graphics and input.
- Store players as a list, even when there is only one.
