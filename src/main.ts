import Phaser from 'phaser';
import { lockPage } from './input/screen';
import { RoomScene } from './scenes/RoomScene';

lockPage();

// The canvas uses real device pixels so shapes and text stay sharp on phones.
const ratio = () => Math.min(window.devicePixelRatio || 1, 3);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#14161c',
  scale: {
    mode: Phaser.Scale.NONE,
    width: Math.round(window.innerWidth * ratio()),
    height: Math.round(window.innerHeight * ratio()),
    zoom: 1 / ratio(),
  },
  input: { mouse: false, touch: false, keyboard: false }, // see src/input
  audio: { noAudio: true },
  banner: false,
  scene: RoomScene,
});

const fit = () => {
  game.scale.setZoom(1 / ratio());
  game.scale.resize(
    Math.round(window.innerWidth * ratio()),
    Math.round(window.innerHeight * ratio()),
  );
};
window.addEventListener('resize', fit);
// iOS can report the old size for a moment after turning.
window.addEventListener('orientationchange', () => setTimeout(fit, 300));
