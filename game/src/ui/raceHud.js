// SOLSTICE GP — HUD and screens.
// Four-corner racing HUD (position/lap top-left, race clock top-centre,
// speed cluster bottom-right, hints bottom-left), a live minimap, and
// the title / garage / results / pause screens. The centre of the
// screen is never covered while driving.

import { formatRaceTime, formatGap } from '../race/raceDirector.js';

function el(id) {
  return document.getElementById(id);
}

export class RaceHud {
  constructor() {
    this.root = el('hud');
    this.posEl = el('hudPos');
    this.lapEl = el('hudLap');
    this.clockEl = el('hudClock');
    this.gapEl = el('hudGap');
    this.bannerEl = el('hudBanner');
    this.splashEl = el('hudPosSplash');
    this.splashTimer = 0;
    this.speedEl = el('hudSpeed');
    this.gearEl = el('hudGear');
    this.rpmBar = el('hudRpmBar');
    this.boostBar = el('hudBoostBar');
    this.boostLabel = el('hudBoostLabel');
    this.lightsEl = el('hudLights');
    this.wrongWayEl = el('hudWrongWay');
    this.hintEl = el('hudHint');
    this.minimap = el('minimap');
    this.minimapCtx = this.minimap.getContext('2d');
    this.bannerTimer = 0;
  }

  showHud(visible) {
    this.root.hidden = !visible;
  }

  showScreen(name) {
    for (const id of ['screenTitle', 'screenGarage', 'screenResults', 'screenPause']) {
      el(id).hidden = id !== name;
    }
    if (!name) {
      for (const id of ['screenTitle', 'screenGarage', 'screenResults', 'screenPause']) {
        el(id).hidden = true;
      }
    }
  }

  banner(text, seconds = 2.2) {
    this.bannerEl.textContent = text;
    this.bannerEl.hidden = !text;
    this.bannerTimer = seconds;
  }

  // The dramatic one: a place gained slams into the centre of the
  // screen huge — "3rd." — holds a beat, then zips up-left and
  // shrinks into the POS readout it just updated.
  positionSplash(place) {
    const ordinals = ['', '1st.', '2nd.', '3rd.', '4th.', '5th.', '6th.'];
    this.splashEl.innerHTML = `<span class="splashPlace">${ordinals[place] || `${place}th.`}</span>`
      + '<span class="splashSub">POSITION UP</span>';
    this.splashEl.hidden = false;
    // Measure both ends of the flight: the splash's own centre and
    // the POS readout's centre, plus the shrink ratio between them.
    const s = this.splashEl.getBoundingClientRect();
    const p = this.posEl.getBoundingClientRect();
    const placeH = this.splashEl.querySelector('.splashPlace').getBoundingClientRect().height;
    this.splashEl.style.setProperty('--fx', `${(p.left + p.width / 2) - (s.left + s.width / 2)}px`);
    this.splashEl.style.setProperty('--fy', `${(p.top + p.height / 2) - (s.top + s.height / 2)}px`);
    this.splashEl.style.setProperty('--fs', Math.max(0.16, p.height / Math.max(1, placeH)).toFixed(3));
    this.splashEl.classList.remove('show');
    void this.splashEl.offsetWidth; // restart the animation
    this.splashEl.classList.add('show');
    this.splashTimer = 1.6;
  }

  tickBanner(dt) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.hidden = true;
    }
    if (this.splashTimer > 0) {
      this.splashTimer -= dt;
      if (this.splashTimer <= 0) this.splashEl.hidden = true;
    }
  }

  setLights(litCount, green) {
    this.lightsEl.hidden = false;
    const lamps = this.lightsEl.querySelectorAll('.lamp');
    lamps.forEach((lamp, i) => {
      lamp.className = `lamp${green ? ' green' : i < litCount ? ' lit' : ''}`;
    });
  }

  hideLights() {
    this.lightsEl.hidden = true;
  }

  // Main per-frame HUD refresh.
  update({ director, playerState, gapSeconds }) {
    const standing = director.playerStanding();
    this.posEl.textContent = `POS ${standing.position}/${standing.of}`;
    const entry = director.entry('player');
    const lapShown = Math.min(entry.lap || 1, director.totalLaps);
    this.lapEl.textContent = director.mode === 'timetrial'
      ? `LAP ${lapShown}/${director.totalLaps}`
      : `LAP ${lapShown}/${director.totalLaps}`;
    this.clockEl.textContent = formatRaceTime(director.clockMs);
    if (entry.lastLapMs != null) {
      const delta = entry.bestLapMs != null && entry.lastLapMs !== entry.bestLapMs
        ? entry.lastLapMs - entry.bestLapMs
        : 0;
      this.gapEl.textContent = director.mode === 'timetrial'
        ? `BEST ${formatRaceTime(entry.bestLapMs)}`
        : `${formatGap(-gapSeconds)} vs LEADER · LAP ${formatRaceTime(entry.lastLapMs)}${delta ? ` (${formatGap(delta / 1000)})` : ''}`;
    } else {
      this.gapEl.textContent = director.mode === 'timetrial' ? 'TIME TRIAL' : '';
    }
    const kmh = Math.round(Math.abs(playerState.velForward) * 3.6);
    this.speedEl.textContent = String(kmh);
    this.gearEl.textContent = playerState.velForward < -0.4 ? 'R' : String(playerState.gear + 1);
    const rpmRatio = (playerState.rpm - playerState.spec.idleRpm)
      / (playerState.spec.maxRpm - playerState.spec.idleRpm);
    this.rpmBar.style.width = `${Math.min(100, Math.max(0, rpmRatio * 100))}%`;
    this.rpmBar.style.background = rpmRatio > 0.55 && rpmRatio < 0.78
      ? '#2fe07a'
      : rpmRatio > 0.9 ? '#ff3b30' : '#ffc22e';
    this.boostBar.style.width = `${Math.round(playerState.boostCharge * 100)}%`;
    this.boostLabel.textContent = playerState.boosting > 0
      ? 'BOOST!'
      : playerState.boostCharge > 0.35 ? 'BOOST READY' : 'DRIFT TO CHARGE';
    this.wrongWayEl.hidden = !playerState.wrongWay;
  }

  // Minimap: the whole spline as a polyline, cars as dots, the finish
  // line as a chequer tick. Drawn in track-local coordinates.
  drawMinimap(spline, cars, playerState) {
    const ctx = this.minimapCtx;
    const w = this.minimap.width;
    const h = this.minimap.height;
    ctx.clearRect(0, 0, w, h);
    if (!this.mapTransform) {
      let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
      for (const p of spline.samples) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      }
      const scale = Math.min(w / (maxX - minX + 30), h / (maxZ - minZ + 30));
      this.mapTransform = { minX, minZ, scale, w, h, spanX: maxX - minX, spanZ: maxZ - minZ };
    }
    const t = this.mapTransform;
    const px = (x) => (x - t.minX) * t.scale + (t.w - t.spanX * t.scale) / 2;
    const pz = (z) => (z - t.minZ) * t.scale + (t.h - t.spanZ * t.scale) / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    spline.samples.forEach((p, i) => {
      if (i % 4 !== 0) return;
      if (i === 0) ctx.moveTo(px(p.x), pz(p.z));
      else ctx.lineTo(px(p.x), pz(p.z));
    });
    ctx.closePath();
    ctx.stroke();
    const start = spline.frameAtDistance(0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px(start.pos.x) - 3, pz(start.pos.z) - 3, 6, 6);
    for (const car of cars) {
      ctx.fillStyle = car === playerState ? '#ffd60a' : '#ff5a4e';
      ctx.beginPath();
      ctx.arc(px(car.x), pz(car.z), car === playerState ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // Player heading arrow.
    ctx.strokeStyle = '#ffd60a';
    ctx.beginPath();
    ctx.moveTo(px(playerState.x), pz(playerState.z));
    ctx.lineTo(
      px(playerState.x) + Math.sin(playerState.heading) * 9,
      pz(playerState.z) + Math.cos(playerState.heading) * 9,
    );
    ctx.stroke();
  }

  resetMinimap() {
    this.mapTransform = null;
  }

  toggleHint() {
    this.hintEl.hidden = !this.hintEl.hidden;
    return !this.hintEl.hidden;
  }
}

// Garage: one card per car and per track, click to select, plus the
// two mode buttons. Rendering is data-driven from the spec tables.
export function renderGarage({ cars, tracks, selectedCar, selectedTrack, onSelectCar, onSelectTrack, onRace, onTimeTrial, onDemoRace, onDemoTimeTrial }) {
  const carGrid = el('garageCars');
  carGrid.innerHTML = '';
  for (const spec of cars) {
    const card = document.createElement('button');
    card.className = `card carCard${spec.id === selectedCar ? ' selected' : ''}`;
    card.innerHTML = `
      <canvas class="cardPreview" data-car="${spec.id}" width="440" height="280"></canvas>
      <span class="cardName">${spec.name}</span>
      <span class="cardTag">${spec.tagline}</span>
      <span class="cardStats">
        <span class="stat">SPD ${'●'.repeat(spec.ratings.speed)}${'○'.repeat(5 - spec.ratings.speed)}</span>
        <span class="stat">ACC ${'●'.repeat(spec.ratings.accel)}${'○'.repeat(5 - spec.ratings.accel)}</span>
        <span class="stat">CRN ${'●'.repeat(spec.ratings.corner)}${'○'.repeat(5 - spec.ratings.corner)}</span>
        <span class="stat">DRF ${'●'.repeat(spec.ratings.drift)}${'○'.repeat(5 - spec.ratings.drift)}</span>
      </span>`;
    card.addEventListener('click', () => onSelectCar(spec.id));
    carGrid.appendChild(card);
  }
  const trackGrid = el('garageTracks');
  trackGrid.innerHTML = '';
  for (const spec of tracks) {
    const card = document.createElement('button');
    card.className = `card${spec.id === selectedTrack ? ' selected' : ''}`;
    card.innerHTML = `
      <span class="cardName">${spec.name}</span>
      <span class="cardTag">${spec.subtitle}</span>`;
    card.addEventListener('click', () => onSelectTrack(spec.id));
    trackGrid.appendChild(card);
  }
  el('btnRace').onclick = onRace;
  el('btnTimeTrial').onclick = onTimeTrial;
  el('btnDemoRace').onclick = onDemoRace;
  el('btnDemoTimeTrial').onclick = onDemoTimeTrial;
}

export function renderResults({ title, rows, playerId, onGarage, onNext, nextLabel }) {
  el('resultsTitle').textContent = title;
  const body = el('resultsBody');
  body.innerHTML = '';
  const leader = rows[0];
  for (const row of rows) {
    const tr = document.createElement('tr');
    if (row.id === playerId) tr.className = 'playerRow';
    const gap = row.finished && leader.finished && row !== leader
      ? formatGap((row.totalMs - leader.totalMs) / 1000)
      : row.finished ? '' : 'DNF';
    tr.innerHTML = `
      <td>${row.position}</td>
      <td>${row.name}</td>
      <td>${row.finished ? formatRaceTime(row.totalMs) : '—'}</td>
      <td>${formatRaceTime(row.bestLapMs)}</td>
      <td>${gap}</td>`;
    body.appendChild(tr);
  }
  el('btnGarage').onclick = onGarage;
  const next = el('btnNext');
  next.textContent = nextLabel;
  next.onclick = onNext;
}
