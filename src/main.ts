import { Game } from './core/Game';
import { AttractState } from './states/AttractState';
import { BootState } from './states/BootState';
import { GameOverState } from './states/GameOverState';
import { LoadingState } from './states/LoadingState';
import { LobbyState } from './states/LobbyState';
import { RaceState, type RaceResult } from './states/RaceState';
import { ResultsState } from './states/ResultsState';
import { SelectState } from './states/SelectState';
import { ServiceState } from './states/ServiceState';
import { CARS } from './vehicles/CarSpecs';
import { TRACKS } from './track/tracks';

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const game = new Game(canvas);

game.states = {
  boot: () => new BootState(game),
  attract: (page?: string) => new AttractState(game, page),
  select: (online?: boolean) => new SelectState(game, !!online),
  lobby: (notice?: string) => new LobbyState(game, notice),
  race: (w) => new RaceState(game, w),
  loading: (trackId, then) => new LoadingState(game, trackId, then),
  results: (data) => new ResultsState(game, data as RaceResult),
  gameOver: () => new GameOverState(game),
  service: () => new ServiceState(game),
};

// ---------------------------------------------------------------- debug entry points (used by automated playtests)
const dbg = game.debug;
const mode = dbg.get('debug');
if (dbg.has('track')) game.session.trackId = TRACKS.find((t) => t.id === dbg.get('track'))?.id ?? 'sunshine';
if (dbg.has('car')) game.session.carId = CARS.find((c) => c.id === dbg.get('car'))?.id ?? 'hayate';
if (dbg.has('paint')) game.session.paint = Number(dbg.get('paint')) || 0;
if (dbg.has('manual')) game.session.manual = true;
if (dbg.has('auto')) game.autopilot = true;

if (mode === 'race') game.setState(game.states.loading(game.session.trackId, (w) => game.states.race(w)));
else if (mode === 'attract') game.setState(game.states.attract(dbg.get('page') ?? 'title'));
else if (mode === 'select') game.setState(game.states.select());
else if (mode === 'service') game.setState(game.states.service());
else if (mode === 'gameover') game.setState(game.states.gameOver());
else game.setState(game.states.boot());

if (!dbg.has('manualtick')) game.start();
(window as unknown as { __game: Game }).__game = game;
