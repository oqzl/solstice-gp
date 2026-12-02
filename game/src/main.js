// SOLSTICE GP — entry point and game loop.
// Wires the fourteen modules together: input, physics substeps, AI, race
// direction, rendering, effects, audio and HUD. Also owns the screenshot
// staging modes (?shot=cover|grid|braking|finish) that pose real in-game
// scenes for the entry screenshots — the same code paths as live play,
// frozen at composed moments.

import { CAR_SPECS, getCarSpec } from './config/carSpecs.js';
import { TRACK_SPECS, getTrackSpec } from './config/trackSpecs.js';
import { TrackSpline, findSignificantCorners } from './track/trackSpline.js';
import {
  createVehicleState,
  detectSlipstream,
  resetCarToTrack,
  resolveCarCollision,
  surfaceAt,
  updateVehiclePhysics,
} from './physics/vehiclePhysics.js';
import { RIVAL_PROFILES, buildRivalInput, computeRubberBandFactor, createRivalDriver } from './ai/rivalDrivers.js';
import { RaceDirector, formatRaceTime } from './race/raceDirector.js';
import { GhostRecorder, ghostPoseAt, loadGhost } from './race/ghostRecorder.js';
import { RaceScene } from './render/raceScene.js';
import { buildCarMesh, poseCarMesh } from './render/carMeshFactory.js';
import { VisualEffects } from './render/visualEffects.js';
import { EngineAudio } from './audio/engineAudio.js';
import { RaceHud, ordinal } from './ui/raceHud.js';

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');

const hud = new RaceHud();
const audio = new EngineAudio();
const scene = new RaceScene(document.getElementById('race-canvas'));

const selection = {
  carId: params.get('car') || 'aurelia-gt4',
  trackId: params.get('track') || 'azure-cliff',
  mode: 'single',
};

let spline = null;
let effects = null;
let cars = []; // {state, visual, driver|null, isPlayer, name}
let director = null;
let ghost = null;
let ghostVisual = null;
let recorder = null;
let appPhase = 'title'; // title | garage | prelights | racing | paused | results | shot
let prelightsTimer = 0;
let finishTimer = -1;
let launchPowerUntil = 0;
let launchPowerScale = 1;
let hintVisible = true;
let racingLineVisible = true;
let lastFrameMs = performance.now();
let wrongWayTrack = { dist: 0, timer: 0, wrong: false };

// ---------------------------------------------------------------- input
const keys = new Set();
let mouseSteer = null;
let mouseThrottle = false;
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyC' && appPhase === 'racing') scene.cycleCamera();
  if (e.code === 'KeyL' && spline) { racingLineVisible = !racingLineVisible; scene.setRacingLineVisible(racingLineVisible); }
  if (e.code === 'KeyM') audio.setMuted(!audio.muted);
  if (e.code === 'KeyH') { hintVisible = !hintVisible; hud.setHintVisible(hintVisible); }
  if (e.code === 'KeyR' && (appPhase === 'racing' || appPhase === 'paused' || appPhase === 'results')) startRace(selection.mode);
  if ((e.code === 'KeyP' || e.code === 'Escape')) {
    if (appPhase === 'racing') { appPhase = 'paused'; hud.showScreen('pause'); audio.stopEngine(); }
    else if (appPhase === 'paused') { appPhase = 'racing'; hud.hideScreens(); }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('pointermove', (e) => {
  if (e.buttons > 0) mouseSteer = Math.max(-1, Math.min(1, (e.clientX / window.innerWidth - 0.5) * 2.2));
});
window.addEventListener('pointerdown', (e) => {
  audio.ensureContext();
  if (appPhase === 'racing' && e.target === scene.renderer.domElement) mouseThrottle = true;
});
window.addEventListener('pointerup', () => { mouseThrottle = false; mouseSteer = null; });
window.addEventListener('contextmenu', (e) => { if (appPhase === 'racing') e.preventDefault(); });

function readPlayerInput() {
  const steerKey = (keys.has('KeyA') || keys.has('ArrowLeft') ? -1 : 0) + (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
  return {
    throttle: keys.has('KeyW') || keys.has('ArrowUp') || mouseThrottle ? 1 : 0,
    brake: keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0,
    steer: mouseSteer != null ? mouseSteer : steerKey,
    drift: keys.has('Space'),
    boost: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}

// ---------------------------------------------------------------- setup
function loadTrack(trackId) {
  const spec = getTrackSpec(trackId);
  spline = new TrackSpline(spec);
  scene.loadTrack(spline, spec);
  scene.setRacingLineVisible(racingLineVisible);
  effects = new VisualEffects(scene.scene);
  hud.prepareMinimap(spline);
  return spec;
}

function makeCar(spec, slot, name, isPlayer, driver = null) {
  const state = createVehicleState(spec, slot.x, slot.z, slot.heading, slot.y);
  surfaceAt(spline, state);
  const visual = buildCarMesh(spec, {});
  scene.addToScene(visual.group);
  const car = { state, visual, driver, isPlayer, name };
  cars.push(car);
  return car;
}

function clearCars() {
  for (const car of cars) scene.removeFromScene(car.visual.group);
  cars = [];
  if (ghostVisual) { scene.removeFromScene(ghostVisual.group); ghostVisual = null; }
}

function startRace(mode) {
  selection.mode = mode;
  audio.ensureContext();
  const trackSpec = loadTrack(selection.trackId);
  clearCars();
  director = new RaceDirector(spline, trackSpec.laps);
  const playerSpec = getCarSpec(selection.carId);
  const rivals = mode === 'single' ? RIVAL_PROFILES.map(createRivalDriver) : [];
  rivals.forEach((driver, i) => {
    const slot = director.gridSlot(i);
    const car = makeCar(driver.spec, slot, driver.name, false, driver);
    director.register(car.state, driver.name, false);
  });
  const playerSlot = director.gridSlot(rivals.length);
  const player = makeCar(playerSpec, playerSlot, 'YOU', true);
  director.register(player.state, 'YOU', true);

  ghost = mode === 'trial' ? loadGhost(selection.trackId) : null;
  if (ghost) {
    ghostVisual = buildCarMesh(playerSpec, { ghost: true });
    scene.addToScene(ghostVisual.group);
  }
  recorder = mode === 'trial' ? new GhostRecorder(selection.trackId) : null;

  hud.hideScreens();
  hud.showHud(true);
  hud.hideLights();
  appPhase = 'prelights';
  prelightsTimer = 900;
  finishTimer = -1;
  wrongWayTrack = { dist: 0, timer: 0, wrong: false };
}

function showGarage() {
  appPhase = 'garage';
  hud.showScreen('garage');
  hud.buildGarage(selection.carId, selection.trackId, showGarageRefresh);
}

function showGarageRefresh(change) {
  Object.assign(selection, change);
  if (change.trackId) { loadTrack(selection.trackId); poseAttractGrid(); }
  hud.buildGarage(selection.carId, selection.trackId, showGarageRefresh);
}

function poseAttractGrid() {
  clearCars();
  const tempDirector = new RaceDirector(spline, 3);
  RIVAL_PROFILES.forEach((profile, i) => {
    const slot = tempDirector.gridSlot(i);
    const state = createVehicleState(getCarSpec(profile.carId), slot.x, slot.z, slot.heading, slot.y);
    const visual = buildCarMesh(state.spec, {});
    scene.addToScene(visual.group);
    poseCarMesh(visual, state);
    cars.push({ state, visual, driver: null, isPlayer: false, name: profile.name });
  });
  const slot = tempDirector.gridSlot(5);
  const state = createVehicleState(getCarSpec(selection.carId), slot.x, slot.z, slot.heading, slot.y);
  const visual = buildCarMesh(state.spec, {});
  scene.addToScene(visual.group);
  poseCarMesh(visual, state);
  cars.push({ state, visual, driver: null, isPlayer: true, name: 'YOU' });
}

function showTitle() {
  appPhase = 'title';
  loadTrack(selection.trackId);
  poseAttractGrid();
  hud.showHud(false);
  hud.showScreen('title');
}

// ---------------------------------------------------------------- loop
function frame(nowMs) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(50, nowMs - lastFrameMs);
  lastFrameMs = nowMs;
  const dt = dtMs / 1000;

  if (appPhase === 'title' || appPhase === 'garage') {
    // Slow orbit around the grid so the title sits over a living circuit.
    const t = nowMs / 9000;
    const cx = 120;
    const cz = 80;
    scene.poseCamera(cx + Math.cos(t) * 150, 55, cz + Math.sin(t) * 150, cx, 0, cz, 55);
    scene.render();
    return;
  }
  if (appPhase === 'shot') { scene.render(); return; }
  if (appPhase === 'paused') { scene.render(); return; }

  const player = cars.find((c) => c.isPlayer);
  if (!player || !director) { scene.render(); return; }

  if (appPhase === 'prelights') {
    prelightsTimer -= dtMs;
    // Revving on the grid: rpm follows the throttle even though the car holds.
    const input = readPlayerInput();
    player.state.rpm = 1100 + input.throttle * 5200;
    if (prelightsTimer <= 0) {
      director.beginLights(nowMs);
      appPhase = 'racing';
    }
  } else if (director.phase === 'lights') {
    const input = readPlayerInput();
    player.state.rpm = 1100 + input.throttle * 5200;
    const event = director.updateLights(dtMs, input.throttle);
    hud.setLights(director.lightsLit, false);
    if (event === 'lamp') audio.startLampBeep();
    if (event === 'go') {
      audio.goBeep();
      hud.setLights(5, true);
      setTimeout(() => hud.hideLights(), 700);
      if (director.launch) {
        hud.showBanner(director.launch.message, 1800, director.launch.perfect ? 'perfect' : '');
        if (director.launch.perfect) { launchPowerScale = 1.3; launchPowerUntil = nowMs + 1300; player.state.boostCharge = Math.max(player.state.boostCharge, 0.85); }
        if (director.launch.bogged) { launchPowerScale = 0.55; launchPowerUntil = nowMs + 1100; }
      }
      if (recorder) recorder.start();
    }
  } else if (director.phase === 'racing' || director.phase === 'finished') {
    stepRace(dt, dtMs, nowMs, player);
  }

  for (const car of cars) {
    poseCarMesh(car.visual, car.state);
    car.visual.setBraking(car.state.speed > 1 && lastInputOf(car).brake > 0);
    car.visual.setBoosting(car.state.boosting);
    if (effects) effects.emitForCar(car.state, dt);
  }
  if (ghostVisual && ghost && director.phase === 'racing') {
    const pose = ghostPoseAt(ghost, spline, director.raceTimeMs);
    ghostVisual.group.position.set(pose.x, pose.y + 0.02, pose.z);
    ghostVisual.group.rotation.y = pose.heading;
  }
  if (effects) {
    effects.update(dt);
    const draft = player.state.slipstream ? cars.find((c) => c.state !== player.state && Math.hypot(c.state.x - player.state.x, c.state.z - player.state.z) < 30)?.state : null;
    effects.updateSlipstream(player.state, draft ?? null);
  }
  scene.updateCamera(player.state, effects, dt, nowMs);
  updateHudFor(player);
  scene.render();
}

const lastInputs = new WeakMap();
function lastInputOf(car) {
  return lastInputs.get(car.state) ?? { brake: 0 };
}

const stuckTimers = new WeakMap();

function stepRace(dt, dtMs, nowMs, player) {
  const allStates = cars.map((c) => c.state);
  // Stuck recovery: a car near-stationary for seconds is wedged on the
  // barrier or beached. AI recovers quickly; the player gets longer, and
  // only while trying to drive, so parking on the grid stays possible.
  if (director.phase === 'racing') {
    for (const car of cars) {
      const limit = car.isPlayer ? 4000 : 2500;
      const trying = !car.isPlayer || readPlayerInput().throttle > 0;
      if (Math.abs(car.state.speed) < 1.2 && trying) {
        const t = (stuckTimers.get(car.state) ?? 0) + dtMs;
        stuckTimers.set(car.state, t);
        if (t > limit) {
          resetCarToTrack(car.state, spline);
          stuckTimers.set(car.state, 0);
          if (car.isPlayer) hud.showBanner('RESET TO TRACK', 1200);
        }
      } else {
        stuckTimers.set(car.state, 0);
      }
    }
  }
  const sub = 2;
  const subDt = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (const car of cars) {
      let input;
      if (car.isPlayer) {
        input = director.phase === 'finished' ? { throttle: 0.4, brake: 0, steer: 0, drift: false, boost: false } : readPlayerInput();
        const slip = detectSlipstream(car.state, allStates);
        car.state.slipstream = Boolean(slip);
        const power = nowMs < launchPowerUntil ? launchPowerScale : 1;
        updateVehiclePhysics(car.state, input, spline, subDt, { powerScale: power * (slip ? 1.08 : 1) });
      } else {
        input = buildRivalInput(car.driver, car.state, spline, allStates, subDt);
        const band = computeRubberBandFactor(car.state.trackDist, player.state.trackDist, spline);
        car.state.slipstream = Boolean(detectSlipstream(car.state, allStates));
        updateVehiclePhysics(car.state, input, spline, subDt, { powerScale: band });
      }
      lastInputs.set(car.state, input);
      if (car.state.hitBarrier || car.state.contact) audio.contactScrape();
      if (input.boost && car.state.boosting && s === 0) audio.boostWhoosh();
    }
    for (let i = 0; i < allStates.length; i++) {
      for (let j = i + 1; j < allStates.length; j++) resolveCarCollision(allStates[i], allStates[j]);
    }
  }

  const events = director.update(dtMs, nowMs);
  for (const event of events) {
    if (event.type === 'lap' && event.entry.isPlayer) {
      audio.lapChime();
      const entry = event.entry;
      if (entry.lap === director.totalLaps) hud.showBanner('FINAL LAP', 2400);
      else if (entry.lapDeltaMs != null) hud.showBanner(`LAP ${formatRaceTime(event.lapMs)}`, 1600);
      if (recorder) recorder.record(0, player.state);
    }
    if (event.type === 'finish' && event.entry.isPlayer) {
      audio.finishFanfare();
      finishTimer = 1500;
      if (recorder) {
        const stored = recorder.finishAndStore(event.entry.totalMs);
        if (stored) hud.showBanner('NEW GHOST SAVED', 2000, 'perfect');
      }
    }
  }
  if (recorder && recorder.recording) recorder.record(dtMs, player.state);

  // Wrong-way: racing speed while unwrapped progress runs backwards.
  const entry = director.entryOf(player.state);
  wrongWayTrack.timer += dtMs;
  if (wrongWayTrack.timer > 1600) {
    wrongWayTrack.wrong = entry.raceDist < wrongWayTrack.dist - 6 && Math.abs(player.state.speed) > 5;
    wrongWayTrack.dist = entry.raceDist;
    wrongWayTrack.timer = 0;
  }

  if (finishTimer > 0) {
    finishTimer -= dtMs;
    if (finishTimer <= 0) showResults();
  }
  audio.updateEngine(player.state, player.state.spec.engineTone);
}

function updateHudFor(player) {
  if (!director) return;
  const entry = director.entryOf(player.state);
  const totalCars = cars.length;
  hud.updateHud({
    position: selection.mode === 'trial' ? 1 : director.playerPosition(player.state),
    totalCars,
    lap: entry ? entry.lap : 1,
    totalLaps: director.totalLaps,
    raceMs: director.raceTimeMs,
    gapMs: selection.mode === 'trial' ? null : director.gapToLeaderMs(player.state),
    lastLapMs: entry ? entry.lastLapMs : null,
    speedKmh: Math.abs(player.state.speed) * 3.6,
    gear: player.state.gear,
    rpmFrac: (player.state.rpm - 1100) / 7100,
    boost: player.state.boostCharge,
    wrongWay: wrongWayTrack.wrong,
  });
  hud.drawMinimap(cars.map((c) => ({ state: c.state, isPlayer: c.isPlayer })), player.state);
}

function showResults() {
  appPhase = 'results';
  audio.stopEngine();
  const results = director.results();
  const playerEntry = results.find((r) => r.isPlayer);
  const note = selection.mode === 'trial'
    ? `Time trial complete: ${formatRaceTime(playerEntry.totalMs)}. Your best run is saved as the ghost for this circuit.`
    : `You finished ${ordinal(playerEntry.position)} of ${results.length}. Best lap ${formatRaceTime(playerEntry.bestLapMs)}.`;
  hud.renderResults(results, playerEntry, note);
  hud.showScreen('results');
}

// ---------------------------------------------------------------- buttons
document.getElementById('btn-single-race').addEventListener('click', () => { audio.ensureContext(); selection.mode = 'single'; showGarage(); });
document.getElementById('btn-time-trial').addEventListener('click', () => { audio.ensureContext(); selection.mode = 'trial'; showGarage(); });
document.getElementById('btn-start-race').addEventListener('click', () => startRace(selection.mode));
document.getElementById('btn-back-title').addEventListener('click', () => showTitle());
document.getElementById('btn-next-track').addEventListener('click', () => {
  const idx = TRACK_SPECS.findIndex((t) => t.id === selection.trackId);
  selection.trackId = TRACK_SPECS[(idx + 1) % TRACK_SPECS.length].id;
  startRace(selection.mode);
});
document.getElementById('btn-to-garage').addEventListener('click', () => { loadTrack(selection.trackId); poseAttractGrid(); showGarage(); });
document.getElementById('btn-resume').addEventListener('click', () => { appPhase = 'racing'; hud.hideScreens(); });
document.getElementById('btn-quit-race').addEventListener('click', () => { loadTrack(selection.trackId); poseAttractGrid(); showGarage(); });

// ---------------------------------------------------------------- shots
// Screenshot staging: real cars, real track, real HUD — composed moments.
function stageShot(name) {
  hud.showHud(true);
  hud.hideScreens();
  if (name === 'grid') {
    loadTrack('azure-cliff');
    const d = new RaceDirector(spline, 3);
    RIVAL_PROFILES.forEach((profile, i) => {
      const slot = d.gridSlot(i);
      const state = createVehicleState(getCarSpec(profile.carId), slot.x, slot.z, slot.heading, slot.y);
      const visual = buildCarMesh(state.spec, {});
      scene.addToScene(visual.group);
      poseCarMesh(visual, state);
      cars.push({ state, visual, driver: null, isPlayer: false, name: profile.name });
      if (i === 4) { state.boostCharge = 0.4; }
    });
    const slot = d.gridSlot(5);
    const state = createVehicleState(getCarSpec('aurelia-gt4'), slot.x, slot.z, slot.heading, slot.y);
    state.speed = 9;
    const visual = buildCarMesh(state.spec, {});
    scene.addToScene(visual.group);
    poseCarMesh(visual, state);
    cars.push({ state, visual, driver: null, isPlayer: true, name: 'YOU' });
    effects = new VisualEffects(scene.scene);
    for (let i = 0; i < 26; i++) effects.spawnParticle(state.x, state.y + 0.3, state.z - 1.6, 0xf2f2ee, 2.2, 1.4, 2.5);
    effects.update(0.016);
    hud.setLights(5, true);
    hud.drawMinimap(cars.map((c) => ({ state: c.state, isPlayer: c.isPlayer })), state);
    hud.showBanner('PERFECT START!', 60000, 'perfect');
    hud.updateHud({ position: 6, totalCars: 6, lap: 1, totalLaps: 3, raceMs: 0, gapMs: null, lastLapMs: null, speedKmh: 32, gear: 1, rpmFrac: 0.72, boost: 0.85, wrongWay: false });
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    scene.poseCamera(state.x - fx * 11, state.y + 3.6, state.z - fz * 11, state.x + fx * 16, state.y + 1.4, state.z + fz * 16, 60);
  } else if (name === 'braking') {
    loadTrack('crimson-pass');
    effects = new VisualEffects(scene.scene);
    const corner = findSignificantCorners(spline)[0];
    const place = (specId, distOff, lateral, speed) => {
      const f = spline.frameAtDistance(corner.dist + distOff);
      const state = createVehicleState(getCarSpec(specId), f.x + (-f.tz) * lateral, f.z + f.tx * lateral, Math.atan2(f.tx, f.tz), f.y);
      state.speed = speed;
      state.trackDist = f.dist;
      const visual = buildCarMesh(state.spec, {});
      scene.addToScene(visual.group);
      poseCarMesh(visual, state);
      cars.push({ state, visual, driver: null, isPlayer: false, name: specId });
      return { state, visual };
    };
    const ahead = place('aurelia-gt4', -84, -1.6, 30);
    const player = place('vortex-f09', -118, 0.6, 41);
    player.visual.setBraking(true);
    place('kestrel-b86', -58, 2.4, 34);
    void ahead;
    const playerCar = cars[cars.length - 2];
    hud.drawMinimap(cars.map((c) => ({ state: c.state, isPlayer: c === playerCar })), player.state);
    hud.updateHud({ position: 3, totalCars: 6, lap: 2, totalLaps: 3, raceMs: 98400, gapMs: 1240, lastLapMs: 55210, speedKmh: 148, gear: 4, rpmFrac: 0.6, boost: 0.45, wrongWay: false });
    const s = player.state;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    scene.poseCamera(s.x - fx * 10.5, s.y + 3.8, s.z - fz * 10.5, s.x + fx * 18, s.y + 1.2, s.z + fz * 18, 64);
  } else if (name === 'finish') {
    loadTrack('azure-cliff');
    effects = new VisualEffects(scene.scene);
    const f = spline.frameAtDistance(7);
    const state = createVehicleState(getCarSpec('aurelia-gt4'), f.x, f.z, Math.atan2(f.tx, f.tz), f.y);
    state.speed = 44;
    const visual = buildCarMesh(state.spec, {});
    scene.addToScene(visual.group);
    poseCarMesh(visual, state);
    cars.push({ state, visual, driver: null, isPlayer: true, name: 'YOU' });
    const results = [
      { position: 1, name: 'YOU', isPlayer: true, totalMs: 186420, bestLapMs: 59880, finished: true },
      { position: 2, name: 'V. KOVAC', isPlayer: false, totalMs: 187150, bestLapMs: 60120, finished: true },
      { position: 3, name: 'M. OKAFOR', isPlayer: false, totalMs: 188930, bestLapMs: 60940, finished: true },
      { position: 4, name: 'R. TANAKA', isPlayer: false, totalMs: 190260, bestLapMs: 61510, finished: true },
      { position: 5, name: 'L. MOREAU', isPlayer: false, totalMs: 192480, bestLapMs: 62030, finished: true },
      { position: 6, name: 'J. LINDQVIST', isPlayer: false, totalMs: 194710, bestLapMs: 63380, finished: true },
    ];
    hud.renderResults(results, results[0], 'You finished 1ST of 6. Best lap 00:59.88.');
    hud.showScreen('results');
    hud.showHud(false);
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    scene.poseCamera(state.x - fx * 13, state.y + 4.2, state.z - fz * 13, state.x + fx * 10, state.y + 1.5, state.z + fz * 10, 60);
  } else {
    // cover (default): drift on the run to the finish arch, Azure Cliff.
    loadTrack('azure-cliff');
    effects = new VisualEffects(scene.scene);
    const dist = spline.length - 52;
    const f = spline.frameAtDistance(dist);
    const heading = Math.atan2(f.tx, f.tz);
    const playerState = createVehicleState(getCarSpec('aurelia-gt4'), f.x + (-f.tz) * -1.2, f.z + f.tx * -1.2, heading + 0.32, f.y);
    playerState.speed = 60.5;
    playerState.drifting = true;
    playerState.lateralSpeed = 5.2;
    playerState.driftAngle = 0.3;
    playerState.boostCharge = 1;
    playerState.trackDist = dist;
    const playerVisual = buildCarMesh(playerState.spec, {});
    scene.addToScene(playerVisual.group);
    poseCarMesh(playerVisual, playerState);
    cars.push({ state: playerState, visual: playerVisual, driver: null, isPlayer: true, name: 'YOU' });
    const rivalFrame = spline.frameAtDistance(dist + 17);
    const rivalState = createVehicleState(getCarSpec('vortex-f09'), rivalFrame.x + (-rivalFrame.tz) * 2.4, rivalFrame.z + rivalFrame.tx * 2.4, Math.atan2(rivalFrame.tx, rivalFrame.tz), rivalFrame.y);
    rivalState.speed = 59;
    const rivalVisual = buildCarMesh(rivalState.spec, {});
    scene.addToScene(rivalVisual.group);
    poseCarMesh(rivalVisual, rivalState);
    cars.push({ state: rivalState, visual: rivalVisual, driver: null, isPlayer: false, name: 'V. KOVAC' });
    // Lay a real skid trail: walk the car forward through its slide so the
    // marks and smoke accumulate behind it, then pose it at the end point.
    const startX = playerState.x;
    const startZ = playerState.z;
    playerState.x -= Math.sin(heading) * 7;
    playerState.z -= Math.cos(heading) * 7;
    for (let i = 0; i < 16; i++) {
      playerState.x += Math.sin(heading) * 0.44;
      playerState.z += Math.cos(heading) * 0.44;
      effects.emitForCar(playerState, 0.05);
      effects.update(0.05);
    }
    playerState.x = startX;
    playerState.z = startZ;
    poseCarMesh(playerVisual, playerState);
    hud.prepareMinimap(spline);
    hud.updateHud({ position: 2, totalCars: 6, lap: 2, totalLaps: 3, raceMs: 121340, gapMs: 480, lastLapMs: 60110, speedKmh: 218, gear: 5, rpmFrac: 0.82, boost: 1, wrongWay: false });
    hud.drawMinimap(cars.map((c) => ({ state: c.state, isPlayer: c.isPlayer })), playerState);
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    scene.poseCamera(
      playerState.x - fx * 11.5 - fz * 2.5, playerState.y + 4.0, playerState.z - fz * 11.5 + fx * 2.5,
      playerState.x + fx * 20, playerState.y + 1.6, playerState.z + fz * 20, 66,
    );
  }
  appPhase = 'shot';
  scene.render();
}

// ---------------------------------------------------------------- boot
if (shotMode) {
  stageShot(shotMode);
} else {
  showTitle();
}
requestAnimationFrame(frame);
