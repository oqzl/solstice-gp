// SOLSTICE GP — game orchestration.
// Wires the modules together: menu flow, grid placement, the start
// ritual, the race loop (physics, AI, collisions, laps, effects,
// audio, HUD), time-trial ghosts, and the screenshot staging used to
// capture the entry's five stills from real frames (?shot=...).

import * as THREE from 'three';
import { CAR_SPECS, carSpecById } from './config/carSpecs.js';
import { TRACK_SPECS, trackSpecById } from './config/trackSpecs.js';
import { TrackSpline } from './track/trackSpline.js';
import {
  buildRoadSurfaces, buildRacingLine, buildCheckeredFinishArch,
  buildBrakingBoards, buildStartGantry, setGantryLights, buildGuardrails,
} from './track/trackMeshBuilder.js';
import {
  createVehicleState, stepVehicle, detectSlipstream,
  resolveCarCollision, resetCarToTrack,
} from './physics/vehiclePhysics.js';
import { RIVAL_PROFILES, createRival, updateRival, createDemoDriver, updateDemoDriver } from './ai/rivalDrivers.js';
import { RaceDirector } from './race/raceDirector.js';
import { GhostRecorder, GhostPlayback } from './race/ghostRecorder.js';
import { buildCarMesh, poseCarMesh } from './render/carMeshFactory.js';
import { RaceScene } from './render/raceScene.js';
import { GaragePreviews } from './render/garagePreview.js';
import { TitleShowcase } from './render/titlePreview.js';
import { VisualEffects, SlipstreamStreaks } from './render/visualEffects.js';
import { EngineAudio } from './audio/engineAudio.js';
import { RaceHud, renderGarage, renderResults } from './ui/raceHud.js';

const stage = document.getElementById('stage');
const hud = new RaceHud();
const audio = new EngineAudio();
const ghostRecorder = new GhostRecorder();

const selection = { carId: 'aurelia-gt4', trackId: 'azure-cliff' };
let appState = 'title'; // title | garage | race | results
let paused = false;
let race = null;
let staging = null;

const keys = new Set();
// On-screen driving buttons (touch): each button holds its flag while
// pressed, so multi-touch steering + throttle works.
const touch = { left: false, right: false, throttle: false, brake: false, boost: false };
for (const btn of document.querySelectorAll('.touchBtn')) {
  const key = btn.dataset.k;
  if (key === 'reset') {
    // One-shot: put the player back on the racing line where they sit.
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (race && appState === 'race') {
        resetCarToTrack(race.playerState, race.spline);
        hud.banner('BACK ON TRACK');
      }
    });
    btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
    continue;
  }
  const set = (on) => (ev) => {
    ev.preventDefault();
    touch[key] = on;
    btn.classList.toggle('held', on);
  };
  btn.addEventListener('pointerdown', set(true));
  btn.addEventListener('pointerup', set(false));
  btn.addEventListener('pointercancel', set(false));
  btn.addEventListener('pointerleave', set(false));
  btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
}
addEventListener('pointerdown', (ev) => {
  if (ev.pointerType !== 'touch' || document.body.classList.contains('touch')) return;
  document.body.classList.add('touch');
  document.getElementById('hudHint').textContent =
    '◀ ▶ steer · hold ACCEL to drive · BRAKE mid-corner = drift · BOOST when the bar is full';
}, { capture: true });

addEventListener('keydown', (ev) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(ev.code)) ev.preventDefault();
  keys.add(ev.code);
  if (!race) return;
  if (ev.code === 'KeyC') { race.scene.cycleCamera(); race.manualCamera = true; }
  if (ev.code === 'KeyL') race.racingLine.visible = !race.racingLine.visible;
  if (ev.code === 'KeyH') hud.toggleHint();
  if (ev.code === 'KeyM') audio.toggleMute();
  if (ev.code === 'KeyR' && appState === 'race') startRace(race.mode);
  if ((ev.code === 'KeyP' || ev.code === 'Escape') && appState === 'race') togglePause();
});
addEventListener('keyup', (ev) => keys.delete(ev.code));
stage.addEventListener('contextmenu', (ev) => ev.preventDefault());

// Demo showcase: light the on-screen controls with the inputs the
// autopilot is making, so the driving reads as operation, not magic.
// The physics steer sign is used directly: positive steer turns the
// car toward screen-left, matching the LEFT button.
function highlightDemoInputs(input) {
  const lit = {
    left: input.steer > 0.2,
    right: input.steer < -0.2,
    throttle: input.throttle > 0.05,
    brake: input.brake > 0.05,
    boost: !!input.boost,
  };
  for (const [key, on] of Object.entries(lit)) {
    const btn = document.querySelector(`.touchBtn[data-k="${key}"]`);
    if (btn) btn.classList.toggle('held', on);
  }
}

function clearDemoHighlights() {
  document.querySelectorAll('.touchBtn.held').forEach((b) => b.classList.remove('held'));
}

function playerInput() {
  const left = keys.has('KeyA') || keys.has('ArrowLeft') || touch.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || touch.right;
  return {
    throttle: keys.has('KeyW') || keys.has('ArrowUp') || touch.throttle ? 1 : 0,
    brake: keys.has('KeyS') || keys.has('ArrowDown') || touch.brake ? 1 : 0,
    // Sign note: in the physics frame a positive steer increases the
    // heading, which on screen is a LEFT turn (the heading is measured
    // against the viewer's z axis). The human-facing mapping is
    // therefore inverted here; the AI drivers close their loop on
    // heading directly and keep the physics convention.
    steer: (left ? 1 : 0) + (right ? -1 : 0),
    // Handbrake rule: BRAKE while steering at speed is a drift, on
    // every input method. It is what a player expects the brake
    // pedal to do mid-corner, and touch has no separate drift key.
    drift: keys.has('Space')
      || ((keys.has('KeyS') || keys.has('ArrowDown') || touch.brake)
        && (left || right)
        && race && Math.abs(race.playerState.velForward) > 11),
    boost: keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.boost,
  };
}

function gridSlot(index, spline) {
  // Two columns behind the finish line, staggered by row.
  const row = Math.floor(index / 2);
  const col = index % 2 === 0 ? -1 : 1;
  return { dist: spline.length - 26 - row * 11, lateral: col * 3.1 };
}

function buildRace(mode, demo = false) {
  const trackSpec = trackSpecById(selection.trackId);
  const spline = new TrackSpline(trackSpec);
  const scene = new RaceScene(stage, trackSpec, spline);
  scene.scene.add(buildRoadSurfaces(spline));
  const racingLine = buildRacingLine(spline);
  scene.scene.add(racingLine);
  scene.scene.add(buildCheckeredFinishArch(spline));
  scene.scene.add(buildBrakingBoards(spline));
  scene.scene.add(buildGuardrails(spline));
  const gantry = buildStartGantry(spline);
  scene.scene.add(gantry);

  const effects = new VisualEffects(scene.scene);
  const streaks = new SlipstreamStreaks(scene.scene);
  const director = new RaceDirector({ mode, totalLaps: 3, spline });
  director.register('player', true);

  const playerSpec = carSpecById(selection.carId);
  const playerSlot = gridSlot(5, spline);
  const playerState = createVehicleState(playerSpec, spline, playerSlot.dist, playerSlot.lateral);
  const playerMesh = buildCarMesh(playerSpec);
  scene.scene.add(playerMesh);
  scene.setMirrors(playerMesh.userData.mirrors);

  // Demo mode: a dedicated showcase driver pilots the player's own
  // car — out-in-out lines, hairpin drifts, boost on the exits — with
  // real inputs through the real physics, nothing scripted. Its state
  // is swapped for the player's so the camera, HUD and results all
  // treat it as the player car. Works for both race and time trial.
  let demoDriver = null;
  if (demo) {
    demoDriver = createDemoDriver(playerSpec, spline, playerSlot.dist, playerSlot.lateral);
    demoDriver.state = playerState;
  }

  const rivals = [];
  const rivalMeshes = [];
  if (mode === 'race') {
    RIVAL_PROFILES.forEach((profile, i) => {
      const spec = carSpecById(profile.carId);
      const slot = gridSlot(i, spline);
      const rival = createRival(profile, spec, spline, slot.dist, slot.lateral);
      rivals.push(rival);
      const mesh = buildCarMesh(spec);
      scene.scene.add(mesh);
      rivalMeshes.push(mesh);
      director.register(profile.name, false);
    });
  }

  let ghost = null;
  let ghostMesh = null;
  if (mode === 'timetrial') {
    const record = ghostRecorder.load(selection.trackId, selection.carId);
    if (record) {
      ghost = new GhostPlayback(record);
      ghostMesh = buildCarMesh(playerSpec);
      ghostMesh.traverse((obj) => {
        if (obj.material) {
          obj.material = obj.material.clone();
          obj.material.transparent = true;
          obj.material.opacity = 0.35;
        }
      });
      scene.scene.add(ghostMesh);
    }
    // The demo never records: its ghost would be unbeatable by design.
    if (!demo) ghostRecorder.start(selection.trackId, selection.carId);
  }

  hud.resetMinimap();
  return {
    mode, trackSpec, spline, scene, racingLine, gantry, effects, streaks,
    director, playerState, playerMesh, rivals, rivalMeshes, ghost, ghostMesh,
    demoDriver, demo, demoActive: demo,
    started: false, finishedShown: false, resetBannerTimer: 0, prevPosition: null,
    passSigns: new Map(), leadTime: 0, camBefore: null, manualCamera: false, autoCockpit: false,
    names: new Map([['player', demo ? 'DEMO' : 'YOU']]),
  };
}

function startRace(mode, demo = false) {
  if (race) {
    race.scene.renderer.dispose();
    stage.innerHTML = '';
  }
  race = buildRace(mode, demo);
  document.body.classList.toggle('demo', demo);
  appState = 'race';
  paused = false;
  hud.showScreen(null);
  hud.showHud(true);
  hud.hideLights();
  audio.start();
  audio.setMusic('race');
}

function togglePause() {
  paused = !paused;
  hud.showScreen(paused ? 'screenPause' : null);
}

let garagePreviews = null;
function showGarageRefresh() {
  renderGarage({
    cars: CAR_SPECS,
    tracks: TRACK_SPECS,
    selectedCar: selection.carId,
    selectedTrack: selection.trackId,
    onSelectCar: (id) => { selection.carId = id; showGarageRefresh(); },
    onSelectTrack: (id) => { selection.trackId = id; showGarageRefresh(); },
    onRace: () => startRace('race'),
    onTimeTrial: () => startRace('timetrial'),
    onDemoRace: () => startRace('race', true),
    onDemoTimeTrial: () => startRace('timetrial', true),
  });
  document.body.classList.remove('demo');
  if (!garagePreviews) garagePreviews = new GaragePreviews();
  garagePreviews.mount(document.getElementById('garageCars'));
  garagePreviews.setSelected(selection.carId);
  hud.showScreen('screenGarage');
  appState = 'garage';
  audio.setMusic('garage');
}

// Behind the results panel the race never stops: the autopilot
// takes the player's car and the whole field keeps circulating.
// No input is read here — the panel's buttons are the only way out.
function stepResultsDrive(dt) {
  const { director, spline, playerState } = race;
  let driver = race.demo ? race.demoDriver : race.resultsDriver;
  if (!driver) {
    driver = createDemoDriver(playerState.spec, spline, playerState.dist, playerState.lateral);
    driver.state = playerState;
    race.resultsDriver = driver;
  }
  const allStates = [playerState, ...race.rivals.map((r) => r.state)];
  updateDemoDriver(driver, dt, spline, allStates);
  const playerEntry = director.entry('player');
  for (const rival of race.rivals) {
    const rivalEntry = director.entry(rival.profile.name);
    updateRival(rival, dt, spline, allStates, playerEntry.raceDist, rivalEntry.raceDist);
    if (rival.state.stuckTime > 2.5) resetCarToTrack(rival.state, spline);
  }
  if (playerState.stuckTime > 3) resetCarToTrack(playerState, spline);
  for (let i = 0; i < allStates.length; i += 1) {
    for (let j = i + 1; j < allStates.length; j += 1) {
      resolveCarCollision(allStates[i], allStates[j]);
    }
  }
  race.effects.emitForCar('player', playerState, dt);
  race.rivals.forEach((rival, i) => race.effects.emitForCar(`rival${i}`, rival.state, dt));
  race.effects.update(dt);
  if (race.ghostMesh) race.ghostMesh.visible = false;
  poseCarMesh(race.playerMesh, playerState);
  race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
  race.scene.updateCamera(playerState, dt, true, spline);
  const rpmRatio = (playerState.rpm - playerState.spec.idleRpm)
    / (playerState.spec.maxRpm - playerState.spec.idleRpm);
  audio.setEngine(rpmRatio, playerState.lastInput.throttle, Math.abs(playerState.velForward) / playerState.spec.topSpeed);
}

function showResults() {
  const rows = race.director.results().map((row) => ({
    ...row,
    name: row.isPlayer ? (race.demo ? 'DEMO' : 'YOU') : row.id,
  }));
  const playerRow = rows.find((r) => r.isPlayer);
  const place = ['', '1ST', '2ND', '3RD', '4TH', '5TH', '6TH'][playerRow.position];
  const title = race.demo
    ? (race.mode === 'timetrial' ? 'DEMO — TIME TRIAL' : `DEMO — ${place} PLACE`)
    : race.mode === 'timetrial'
      ? `TIME TRIAL — ${playerRow.finished ? 'FINISH' : 'OUT OF TIME'}`
      : `${place} PLACE`;
  const trackIndex = TRACK_SPECS.findIndex((t) => t.id === selection.trackId);
  const nextTrack = TRACK_SPECS[(trackIndex + 1) % TRACK_SPECS.length];
  renderResults({
    title,
    rows,
    playerId: 'player',
    nextLabel: `NEXT: ${nextTrack.name.toUpperCase()}`,
    onGarage: showGarageRefresh,
    onNext: () => {
      selection.trackId = nextTrack.id;
      startRace(race.mode, race.demo);
    },
  });
  hud.showScreen('screenResults');
  hud.showHud(false);
  appState = 'results';
  audio.setMusic('garage');
  audio.fanfare();
}

function raceDistOf(director, id, state) {
  const e = director.entry(id);
  if (!e) return state.dist;
  return e.raceDist;
}

let lastStamp = performance.now();
let lastStageW = 0;
let lastStageH = 0;
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.05, (now - lastStamp) / 1000);
  lastStamp = now;
  // Phone browsers resize the web view as their toolbars come and
  // go, and the resize event does not always reach the page — a
  // canvas left at its first-measured height leaves the bottom of
  // the screen black and cuts the steering wheel out of the driver
  // view. Refit whenever the stage's size has actually changed.
  if (race && (stage.clientWidth !== lastStageW || stage.clientHeight !== lastStageH)) {
    lastStageW = stage.clientWidth;
    lastStageH = stage.clientHeight;
    race.scene.resize(stage);
  }
  if (staging) {
    staging(dt);
    race.scene.render();
    return;
  }
  if (!race || appState !== 'race' || paused) {
    if (appState === 'title' && titleShowcase) titleShowcase.tick(dt);
    if (appState === 'garage' && garagePreviews) garagePreviews.tick(dt);
    // The results screen is a window, not a freeze: the field
    // keeps circulating behind the panel, the player's car handed
    // to the autopilot. Input goes nowhere; only the buttons work.
    if (race && appState === 'results') stepResultsDrive(dt);
    if (race && (appState === 'race' || appState === 'results')) race.scene.render();
    return;
  }
  const { director, spline, playerState } = race;
  director.update(dt);

  // Start lights: cars are held on the grid until green.
  if (director.phase === 'lights') {
    const rpmRatio = (playerState.rpm - playerState.spec.idleRpm)
      / (playerState.spec.maxRpm - playerState.spec.idleRpm);
    const input = race.demo
      ? { throttle: 0, brake: 0, steer: 0, drift: false, boost: false }
      : playerInput();
    playerState.rpm += ((playerState.spec.idleRpm + input.throttle * 4200) - playerState.rpm) * Math.min(1, dt * 6);
    const ev = director.updateLights(dt, input.throttle > 0.1 ? rpmRatio : null);
    hud.setLights(director.lightsLit, false);
    setGantryLights(race.gantry, director.lightsLit, false);
    if (ev && ev.type === 'light') audio.beep(false);
    if (ev && ev.type === 'green') {
      audio.beep(true);
      hud.setLights(5, true);
      setGantryLights(race.gantry, 5, true);
      setTimeout(() => hud.hideLights(), 900);
      if (race.demo) {
        hud.banner('DEMO — AUTOPILOT');
      } else if (ev.perfectStart) {
        playerState.boosting = 0.9;
        playerState.velForward = 6;
        hud.banner('PERFECT START!');
      } else {
        hud.banner('GO!');
      }
    }
    poseCarMesh(race.playerMesh, playerState);
    race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
    race.scene.updateCamera(playerState, dt);
    race.scene.render();
    hud.update({ director, playerState, gapSeconds: 0 });
    return;
  }

  // Racing.
  const playerEntry = director.entry('player');
  if (race.demo && race.demoActive) {
    // The autopilot drives through the same input channel a human
    // uses; its inputs are lit on the on-screen controls as it makes
    // them. Any real input from the player takes the wheel back.
    updateDemoDriver(race.demoDriver, dt, spline,
      [playerState, ...race.rivals.map((r) => r.state)]);
    highlightDemoInputs(playerState.lastInput);
    const human = playerInput();
    if (human.throttle > 0 || human.brake > 0 || human.steer !== 0 || human.boost) {
      race.demoActive = false;
      clearDemoHighlights();
      hud.banner('YOU ARE DRIVING');
    }
  } else {
    stepVehicle(playerState, playerInput(), dt, spline);
  }
  detectSlipstream(playerState, race.rivals.map((r) => r.state));
  for (const rival of race.rivals) {
    const rivalEntry = director.entry(rival.profile.name);
    updateRival(rival, dt, spline, [playerState, ...race.rivals.map((r) => r.state)],
      playerEntry.raceDist, rivalEntry.raceDist);
    detectSlipstream(rival.state, [playerState, ...race.rivals.map((r) => r.state)]);
  }
  const allStates = [playerState, ...race.rivals.map((r) => r.state)];
  for (let i = 0; i < allStates.length; i += 1) {
    for (let j = i + 1; j < allStates.length; j += 1) {
      if (resolveCarCollision(allStates[i], allStates[j])) { audio.scrape(); audio.thud(); }
    }
  }

  // Wrong-way: heading opposed to the spline tangent at speed.
  const frame = spline.frameAtDistance(playerState.dist);
  const dot = Math.sin(playerState.heading) * frame.tangent.x
    + Math.cos(playerState.heading) * frame.tangent.z;
  playerState.wrongWay = dot < -0.25 && Math.abs(playerState.velForward) > 3;

  // Recovery assist for the player.
  if (playerState.stuckTime > 3) {
    resetCarToTrack(playerState, spline);
    document.getElementById('resetBanner').hidden = false;
    race.resetBannerTimer = 1.6;
  }
  for (const rival of race.rivals) {
    if (rival.state.stuckTime > 2.5) resetCarToTrack(rival.state, spline);
  }
  if (race.resetBannerTimer > 0) {
    race.resetBannerTimer -= dt;
    if (race.resetBannerTimer <= 0) document.getElementById('resetBanner').hidden = true;
  }

  // Lap bookkeeping and events.
  const nowMs = director.clockMs;
  const playerEvent = director.updateCar('player', playerState.dist, nowMs);
  if (playerEvent && playerEvent.type === 'lap') {
    audio.lapChime();
    hud.banner(playerEvent.finalLap ? 'FINAL LAP' : `LAP ${playerEvent.lap}`, 1.8);
  }
  if (playerEvent && playerEvent.type === 'finish') {
    if (race.mode === 'timetrial' && !race.demo) {
      const total = director.entry('player').totalMs;
      if (ghostRecorder.stopAndSave(total)) hud.banner('NEW GHOST SAVED!', 2.6);
    }
  }
  for (const rival of race.rivals) {
    director.updateCar(rival.profile.name, rival.state.dist, nowMs);
  }
  if (race.mode === 'timetrial' && !race.demo) ghostRecorder.sample(dt, playerState);

  // Ghost playback.
  if (race.ghost && race.ghostMesh) {
    const pose = race.ghost.poseAt(director.clockMs, spline);
    if (pose) {
      race.ghostMesh.position.set(pose.x, pose.y + 0.02, pose.z);
      race.ghostMesh.rotation.y = pose.heading;
      race.ghostMesh.visible = true;
    } else {
      race.ghostMesh.visible = false;
    }
  }

  // Effects, audio, camera, HUD.
  race.effects.emitForCar('player', playerState, dt);
  race.rivals.forEach((rival, i) => race.effects.emitForCar(`rival${i}`, rival.state, dt));
  race.effects.update(dt);
  if (playerState.slipstream) race.streaks.showFor(playerState);
  else race.streaks.hide();
  const rpmRatio = (playerState.rpm - playerState.spec.idleRpm)
    / (playerState.spec.maxRpm - playerState.spec.idleRpm);
  audio.setEngine(rpmRatio, playerState.lastInput.throttle, Math.abs(playerState.velForward) / playerState.spec.topSpeed);
  const sliding = Math.abs(playerState.velLateral) > 2.4 || playerState.drifting ? 1 : 0;
  audio.setSkid(sliding * Math.min(1, Math.abs(playerState.velForward) / 20), playerState.drifting);
  if (playerState.railHit > 0.55) audio.thud();
  if (playerState.lastInput.boost && playerState.boosting > 0.9) audio.boostWhoosh();

  poseCarMesh(race.playerMesh, playerState);
  race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
  const finished = director.phase === 'finished';
  race.scene.updateCamera(playerState, dt, finished, spline);
  race.playerMesh.userData.steeringWheel.visible = race.scene.cameraMode === 3;
  // The driver sits UNDER the roof: in driver view the car's own
  // roof/canopy is never drawn, so the ceiling can never appear
  // in frame (the LM dome otherwise looms ahead of the camera).
  for (const part of race.playerMesh.userData.roofParts || []) {
    part.visible = race.scene.cameraMode !== 3;
  }
  race.scene.render();
  hud.update({
    director,
    playerState,
    gapSeconds: director.gapToLeaderSeconds(playerState.velForward),
  });
  hud.drawMinimap(spline, allStates, playerState);
  hud.tickBanner(dt);

  // A place gained is a moment: splash it centre-screen with a sting.
  const standingNow = director.playerStanding();
  if (race.prevPosition != null && standingNow.position < race.prevPosition
    && director.phase === 'racing') {
    hud.positionSplash(standingNow.position);
    audio.positionUp();
  }
  race.prevPosition = standingNow.position;

  // Passing air: a whoosh each time the player trades places with a
  // rival — up-sweep when passing, down-sweep when passed.
  for (const r of race.rivals) {
    const diff = director.entry(r.profile.name).raceDist - playerEntry.raceDist;
    const prev = race.passSigns.get(r.profile.name);
    if (prev != null && director.phase === 'racing' && Math.abs(playerState.velForward) > 8) {
      if (prev > 0 && diff <= 0) audio.whoosh(false);
      else if (prev < 0 && diff >= 0) audio.whoosh(true);
    }
    race.passSigns.set(r.profile.name, diff);
  }

  // Alone at the front is a reward: after a clear lead holds for a
  // moment the view drops into the driver's seat, and it hands back
  // the chase view the second the fight resumes. A manual camera
  // key (C) disables the automation for the rest of the race.
  if (race.mode === 'race' && !race.manualCamera && director.phase === 'racing') {
    const second = standingNow.rows[1];
    const gapM = standingNow.position === 1 && second
      ? playerEntry.raceDist - second.raceDist
      : 0;
    race.leadTime = gapM > 40 ? race.leadTime + dt : Math.max(0, race.leadTime - dt * 2);
    if (!race.autoCockpit && race.leadTime > 1.6
      && race.scene.cameraMode !== 2 && race.scene.cameraMode !== 3) {
      race.camBefore = race.scene.cameraMode;
      race.scene.cameraMode = 3;
      race.autoCockpit = true;
      hud.banner('DRIVER VIEW');
    } else if (race.autoCockpit && (standingNow.position !== 1 || gapM < 22)) {
      race.scene.cameraMode = race.camBefore != null ? race.camBefore : 0;
      race.autoCockpit = false;
      race.leadTime = 0;
    }
  }

  if (finished && !race.finishedShown) {
    race.finishedShown = true;
    setTimeout(showResults, 1400);
  }
}

// ---------------------------------------------------------------------
// Screenshot staging: deterministic real frames for the entry stills.
// ---------------------------------------------------------------------

function stageCommon(trackId, carId, mode = 'race') {
  selection.trackId = trackId;
  selection.carId = carId;
  startRace(mode);
  race.director.phase = 'racing';
  race.director.greenAt = 0;
  hud.hideLights();
}

function placeCar(state, spline, dist, lateral, speed) {
  const frame = spline.frameAtDistance(dist);
  state.x = frame.pos.x + frame.left.x * lateral;
  state.z = frame.pos.z + frame.left.z * lateral;
  state.y = frame.pos.y;
  state.heading = Math.atan2(frame.tangent.x, frame.tangent.z);
  state.dist = dist;
  state.lateral = lateral;
  state.velForward = speed;
}

function forceEntry(id, lap, raceDist) {
  const e = race.director.entry(id);
  e.crossedStart = true;
  e.passedHalf = true;
  e.lap = lap;
  e.lapStartMs = 0;
  e.raceDist = raceDist;
  return e;
}

function snapCameraBehind(state, back = 9.6, up = 3.6) {
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  race.scene.cameraPos.set(
    state.x - sinH * back,
    state.y + up,
    state.z - cosH * back,
  );
}

function stageCover() {
  stageCommon('azure-cliff', 'aurelia-gt4');
  const { spline, playerState, director } = race;
  director.clockMs = 51230;
  race.scene.cameraMode = 1;
  // The slowest corner on the lap is the hairpin; drift through it.
  const corner = spline.findSignificantCorners()
    .reduce((a, b) => (b.targetSpeed < a.targetSpeed ? b : a));
  const entryDist = (corner ? corner.distance : spline.length * 0.3) - 16;
  placeCar(playerState, spline, entryDist, 1.2, 21);
  snapCameraBehind(playerState, 6.4, 2.3);
  forceEntry('player', 2, spline.length + entryDist);
  const playerEntry = director.entry('player');
  playerEntry.lastLapMs = 53980;
  playerEntry.bestLapMs = 53980;
  race.rivals.forEach((rival, i) => {
    const back = [14, 30, 55, 80, 110][i];
    placeCar(rival.state, spline, entryDist - back, i % 2 === 0 ? -2.4 : 2.2, 23 - i);
    forceEntry(rival.profile.name, 2, spline.length + entryDist - back + (i === 0 ? 18 : 0));
  });
  let t = 0;
  staging = (dt) => {
    t += dt;
    if (t < 1.5) {
      stepVehicle(playerState, { throttle: 0.75, brake: 0, steer: 0.85, drift: true, boost: false }, dt, spline);
      race.rivals.forEach((rival) => {
        stepVehicle(rival.state, { throttle: 0.8, brake: 0, steer: 0.3, drift: false, boost: false }, dt, spline);
      });
      race.effects.emitForCar('player', playerState, dt);
      race.effects.update(dt);
    }
    poseCarMesh(race.playerMesh, playerState);
    race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
    race.scene.updateCamera(playerState, dt);
    hud.update({ director, playerState, gapSeconds: 1.24 });
    hud.drawMinimap(spline, [playerState, ...race.rivals.map((r) => r.state)], playerState);
  };
}

function stageGrid() {
  stageCommon('azure-cliff', 'aurelia-gt4');
  const { spline, playerState, director } = race;
  director.clockMs = 0;
  snapCameraBehind(playerState);
  hud.setLights(5, true);
  setGantryLights(race.gantry, 5, true);
  hud.banner('PERFECT START!');
  playerState.boosting = 0.8;
  staging = (dt) => {
    race.effects.emitForCar('player', playerState, dt);
    race.effects.update(dt);
    poseCarMesh(race.playerMesh, playerState);
    race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
    race.scene.updateCamera(playerState, dt);
    hud.update({ director, playerState, gapSeconds: 0 });
    hud.drawMinimap(spline, [playerState, ...race.rivals.map((r) => r.state)], playerState);
    void dt;
  };
}

function stageBraking() {
  stageCommon('crimson-pass', 'vortex-f09');
  const { spline, playerState, director } = race;
  director.clockMs = 98400;
  const corners = spline.findSignificantCorners();
  const corner = corners[1] || corners[0];
  // Sit 28 m before the 100 board so it and the 50 board frame the shot.
  const brakeDist = (corner ? corner.distance : spline.length * 0.4) - 128;
  placeCar(playerState, spline, brakeDist, -1.4, 33);
  playerState.lastInput = { throttle: 0, brake: 1, steer: 0.1 };
  snapCameraBehind(playerState);
  forceEntry('player', 2, spline.length + brakeDist);
  const playerEntry = director.entry('player');
  playerEntry.lastLapMs = 57410;
  playerEntry.bestLapMs = 57410;
  const offsets = [[26, 1.6], [-30, -1.8], [52, -0.6], [-64, 2.2], [88, 0.4]];
  race.rivals.forEach((rival, i) => {
    const [ahead, lat] = offsets[i];
    placeCar(rival.state, spline, brakeDist + ahead, lat, 31);
    rival.state.lastInput = { throttle: 0, brake: 1, steer: 0 };
    forceEntry(rival.profile.name, 2, spline.length + brakeDist + ahead);
  });
  staging = (dt) => {
    poseCarMesh(race.playerMesh, playerState);
    race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
    race.scene.updateCamera(playerState, dt);
    hud.update({ director, playerState, gapSeconds: 0.62 });
    hud.drawMinimap(spline, [playerState, ...race.rivals.map((r) => r.state)], playerState);
    void dt;
  };
}

function stageCockpit() {
  // ?shot=cockpit&car=<id> stages any car; default is the GT-4.
  const carId = new URLSearchParams(location.search).get('car') || 'aurelia-gt4';
  stageCommon('azure-cliff', carId);
  const { spline, playerState, director } = race;
  director.clockMs = 76400;
  race.scene.cameraMode = 3; // driver's view
  // A fast stretch a third of the way round, clear of the pack:
  // alone in the lead is exactly when this view takes over.
  const runDist = spline.length * 0.36;
  placeCar(playerState, spline, runDist, 0.3, 34);
  forceEntry('player', 2, spline.length + runDist);
  const playerEntry = director.entry('player');
  playerEntry.lastLapMs = 54120;
  playerEntry.bestLapMs = 54120;
  // One rival far behind, the rest further back still: P1, solo.
  race.rivals.forEach((rival, i) => {
    const back = [70, 95, 130, 170, 215][i];
    placeCar(rival.state, spline, runDist - back, i % 2 === 0 ? -2.2 : 2.4, 31);
    forceEntry(rival.profile.name, 2, spline.length + runDist - back);
  });
  race.playerMesh.userData.steeringWheel.visible = true;
  // Match the in-game driver view: the roof is not drawn.
  for (const part of race.playerMesh.userData.roofParts || []) part.visible = false;
  staging = (dt) => {
    stepVehicle(playerState, { throttle: 1, brake: 0, steer: 0, drift: false, boost: false }, dt, spline);
    race.rivals.forEach((rival) => {
      stepVehicle(rival.state, { throttle: 0.9, brake: 0, steer: 0, drift: false, boost: false }, dt, spline);
    });
    playerState.steerVisual = 0.5; // wheel visibly turned in the still
    poseCarMesh(race.playerMesh, playerState);
    race.rivals.forEach((rival, i) => poseCarMesh(race.rivalMeshes[i], rival.state));
    race.scene.updateCamera(playerState, dt, false, spline);
    hud.update({ director, playerState, gapSeconds: 0 });
    hud.drawMinimap(spline, [playerState, ...race.rivals.map((r) => r.state)], playerState);
  };
}

function stageFinish() {
  stageCommon('azure-cliff', 'aurelia-gt4');
  const { spline, playerState, director } = race;
  placeCar(playerState, spline, 6, 0.4, 18);
  const totals = [168420, 169870, 171230, 172980, 174150, 176540];
  const bests = [53980, 54520, 55110, 55680, 56040, 56930];
  const ids = ['player', ...race.rivals.map((r) => r.profile.name)];
  ids.forEach((id, i) => {
    const e = forceEntry(id, 3, spline.length * 3);
    e.finished = true;
    e.totalMs = totals[i];
    e.bestLapMs = bests[i];
  });
  director.finishOrder = ids.slice();
  director.phase = 'finished';
  hud.showHud(false);
  showResults();
  staging = (dt) => {
    race.scene.updateCamera(playerState, dt, true);
    void dt;
  };
}

const STAGERS = {
  cover: stageCover,
  grid: stageGrid,
  braking: stageBraking,
  cockpit: stageCockpit,
  finish: stageFinish,
};

// ---------------------------------------------------------------------

// Menu feedback on every button and card in the game; the
// race-start buttons get the two-note confirm instead of a tick.
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (['btnRace', 'btnTimeTrial', 'btnDemoRace', 'btnDemoTimeTrial'].includes(b.id)) audio.uiConfirm();
  else audio.uiClick();
});

document.getElementById('btnToGarage').addEventListener('click', () => {
  audio.start();
  showGarageRefresh();
});
document.getElementById('btnResume').addEventListener('click', togglePause);
document.getElementById('btnQuit').addEventListener('click', () => {
  paused = false;
  hud.showHud(false);
  showGarageRefresh();
});
addEventListener('resize', () => {
  if (race) race.scene.resize(stage);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    if (race) race.scene.resize(stage);
  });
}

hud.showScreen('screenTitle');
const titleShowcase = new TitleShowcase();
titleShowcase.mount(document.getElementById('titleCar'));
const shot = new URLSearchParams(location.search).get('shot');
if (shot && STAGERS[shot]) {
  hud.showScreen(null);
  STAGERS[shot]();
}
requestAnimationFrame(loop);
