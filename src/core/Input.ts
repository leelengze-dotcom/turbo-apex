/**
 * Unified keyboard + gamepad input with per-frame edge detection.
 * Call update() exactly once per rendered frame before reading.
 */
export type Action =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'accel'
  | 'brake'
  | 'drift'
  | 'gearUp'
  | 'gearDown'
  | 'camera'
  | 'start'
  | 'pause'
  | 'fullscreen'
  | 'confirm'
  | 'back'
  | 'service';

const KEYMAP: Record<Action, string[]> = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  accel: ['KeyW', 'ArrowUp'],
  brake: ['Space', 'KeyS', 'ArrowDown'],
  drift: ['ShiftLeft', 'ShiftRight'],
  gearUp: ['KeyP'],
  gearDown: ['KeyO'],
  camera: ['KeyC'],
  start: ['Enter', 'NumpadEnter'],
  pause: ['Escape'],
  fullscreen: ['KeyF'],
  confirm: ['Enter', 'NumpadEnter', 'Space'],
  back: ['Escape', 'Backspace'],
  service: ['Digit9', 'F2'],
};

const ACTIONS = Object.keys(KEYMAP) as Action[];
const BLOCK_DEFAULT = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Backspace',
  'Tab',
]);

export class Input {
  private keys = new Set<string>();
  private pressedCodes = new Set<string>();
  private cur: Record<string, boolean> = {};
  private prev: Record<string, boolean> = {};
  private edge: Record<string, boolean> = {};
  private repeatTimer: Record<string, number> = {};
  private repeatEdge: Record<string, boolean> = {};
  private typedPending: string[] = [];
  /** Characters typed this frame (letters and digits upper-cased, '\b' for backspace). */
  typed: string[] = [];

  /** Analog values (gamepad aware). */
  steer = 0;
  throttle = 0;
  brake = 0;
  anyPressed = false;
  gamepadConnected = false;
  lastDevice: 'keyboard' | 'gamepad' = 'keyboard';
  /** Listeners fired on the first user gesture (needed to unlock audio). */
  onFirstGesture: (() => void) | null = null;
  private gestured = false;

  constructor(private target: HTMLElement | Window = window) {
    window.addEventListener('keydown', (e) => {
      if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
      if (e.code === 'F2' || e.code === 'Tab') e.preventDefault();
      if (!e.repeat) this.pressedCodes.add(e.code);
      if (e.key === 'Backspace') this.typedPending.push('\b');
      else if (e.key.length === 1 && /[a-z0-9]/i.test(e.key)) this.typedPending.push(e.key.toUpperCase());
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
      this.gesture();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('pointerdown', () => this.gesture());
    window.addEventListener('gamepadconnected', () => (this.gamepadConnected = true));
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadConnected = navigator.getGamepads().some((g) => !!g);
    });
  }

  private gesture(): void {
    if (!this.gestured) {
      this.gestured = true;
      this.onFirstGesture?.();
    }
  }

  get hasGesture(): boolean {
    return this.gestured;
  }

  update(dt: number): void {
    const pad = this.readGamepad();
    this.anyPressed = this.pressedCodes.size > 0 || pad.anyPressed;
    for (const a of ACTIONS) {
      this.prev[a] = this.cur[a];
      let down = false;
      let tapped = false;
      for (const code of KEYMAP[a]) {
        if (this.keys.has(code)) down = true;
        if (this.pressedCodes.has(code)) tapped = true;
      }
      if (pad.buttons[a]) down = true;
      this.cur[a] = down || tapped;
      this.edge[a] = tapped || (down && !this.prev[a]);
      // auto-repeat for menu navigation
      this.repeatEdge[a] = this.edge[a];
      if (this.edge[a]) this.repeatTimer[a] = 0.38;
      else if (down) {
        this.repeatTimer[a] = (this.repeatTimer[a] ?? 0.38) - dt;
        if (this.repeatTimer[a] <= 0) {
          this.repeatEdge[a] = true;
          this.repeatTimer[a] = 0.09;
        }
      }
    }
    this.pressedCodes.clear();
    this.typed = this.typedPending;
    this.typedPending = [];

    // analog
    const kbSteer = (this.cur.right ? 1 : 0) - (this.cur.left ? 1 : 0);
    this.steer = Math.abs(pad.steer) > Math.abs(kbSteer) ? pad.steer : kbSteer;
    const kbThrottle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const kbBrake = KEYMAP.brake.some((k) => this.keys.has(k)) ? 1 : 0;
    this.throttle = Math.max(kbThrottle, pad.throttle);
    this.brake = Math.max(kbBrake, pad.brake);
  }

  down(a: Action): boolean {
    return !!this.cur[a];
  }
  pressed(a: Action): boolean {
    return !!this.edge[a];
  }
  /** Edge with key auto-repeat; for menu cursors. */
  repeat(a: Action): boolean {
    return !!this.repeatEdge[a];
  }
  /** Consume an edge so a second reader in the same frame does not also act on it. */
  consume(a: Action): void {
    this.edge[a] = false;
    this.repeatEdge[a] = false;
  }

  private padPrev: boolean[] = [];
  private readGamepad(): {
    buttons: Partial<Record<Action, boolean>>;
    steer: number;
    throttle: number;
    brake: number;
    anyPressed: boolean;
  } {
    const res = {
      buttons: {} as Partial<Record<Action, boolean>>,
      steer: 0,
      throttle: 0,
      brake: 0,
      anyPressed: false,
    };
    if (!navigator.getGamepads) return res;
    const pads = navigator.getGamepads();
    let gp: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) {
        gp = p;
        break;
      }
    }
    if (!gp) return res;
    this.gamepadConnected = true;
    const b = (i: number) => (gp!.buttons[i] ? gp!.buttons[i].pressed : false);
    const bv = (i: number) => (gp!.buttons[i] ? gp!.buttons[i].value : 0);
    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    const dead = 0.16;
    let steer = Math.abs(ax) > dead ? (ax - Math.sign(ax) * dead) / (1 - dead) : 0;
    if (b(14)) steer = -1;
    if (b(15)) steer = 1;
    res.steer = Math.max(-1, Math.min(1, steer));
    res.throttle = Math.max(bv(7), b(0) ? 1 : 0);
    res.brake = Math.max(bv(6), b(2) ? 1 : 0);
    const B = res.buttons;
    B.up = b(12) || ay < -0.6;
    B.down = b(13) || ay > 0.6;
    B.left = b(14) || ax < -0.6;
    B.right = b(15) || ax > 0.6;
    B.accel = res.throttle > 0.3;
    B.brake = res.brake > 0.3;
    B.drift = b(1);
    B.gearDown = b(4);
    B.gearUp = b(5);
    B.camera = b(3);
    B.start = b(9);
    B.pause = b(9);
    B.confirm = b(0) || b(9);
    B.back = b(1);
    for (let i = 0; i < gp.buttons.length; i++) {
      const p = b(i);
      if (p && !this.padPrev[i]) res.anyPressed = true;
      this.padPrev[i] = p;
    }
    if (res.anyPressed) {
      this.lastDevice = 'gamepad';
      this.gesture();
    }
    return res;
  }
}
