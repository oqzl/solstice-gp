// SOLSTICE GP — HUD and screens.
// All DOM lives in index.html; this file caches it, keeps the four-corner
// HUD current, draws the minimap, and renders the garage cards and results
// table. The centre of the screen is never touched while racing.

import { CAR_SPECS } from '../config/carSpecs.js';
import { TRACK_SPECS } from '../config/trackSpecs.js';
import { formatGap, formatRaceTime } from '../race/raceDirector.js';

const $ = (id) => document.getElementById(id);

export class RaceHud {
  constructor() {
    this.el = {
      hud: $('hud'),
      position: $('hud-position'),
      lap: $('hud-lap'),
      clock: $('hud-clock'),
      gap: $('hud-gap'),
      banner: $('hud-banner'),
      speed: $('hud-speed-value'),
      gear: $('hud-gear'),
      rpmFill: $('hud-rpm-fill'),
      boost: $('hud-boost'),
      boostFill: $('hud-boost-fill'),
      boostLabel: $('hud-boost-label'),
      wrongWay: $('hud-wrongway'),
      hint: $('hud-hint'),
      lights: $('start-lights'),
      lamps: [...document.querySelectorAll('#start-lights .lamp')],
      countdownWord: $('countdown-word'),
      minimap: $('minimap'),
      status: $('status'),
    };
    this.bannerTimer = null;
    this.minimapPath = null;
  }

  showHud(visible) {
    this.el.hud.hidden = !visible;
  }

  showScreen(name) {
    for (const id of ['screen-title', 'screen-garage', 'screen-results', 'screen-pause']) {
      $(id).hidden = id !== `screen-${name}`;
    }
  }

  hideScreens() {
    this.showScreen('none');
  }

  updateHud(data) {
    this.el.position.textContent = `POS ${data.position}/${data.totalCars}`;
    this.el.lap.textContent = `LAP ${Math.min(data.lap, data.totalLaps)}/${data.totalLaps}`;
    this.el.clock.textContent = formatRaceTime(data.raceMs);
    this.el.gap.textContent = data.gapMs != null ? formatGap(-Math.abs(data.gapMs)) : (data.lastLapMs ? `LAP ${formatRaceTime(data.lastLapMs)}` : '');
    this.el.speed.textContent = String(Math.round(data.speedKmh));
    this.el.gear.textContent = data.speedKmh < 1 && data.gear === 1 ? 'N' : String(data.gear);
    this.el.rpmFill.style.width = `${Math.round(data.rpmFrac * 100)}%`;
    this.el.boostFill.style.width = `${Math.round(data.boost * 100)}%`;
    const ready = data.boost >= 0.99;
    this.el.boost.classList.toggle('ready', ready);
    this.el.boostLabel.textContent = ready ? 'BOOST READY' : 'BOOST';
    this.el.wrongWay.hidden = !data.wrongWay;
    this.el.status.textContent = `Position ${data.position} of ${data.totalCars}, lap ${data.lap} of ${data.totalLaps}, ${Math.round(data.speedKmh)} kilometres per hour`;
  }

  setLights(litCount, go) {
    this.el.lights.hidden = litCount <= 0 && !go;
    this.el.lights.classList.toggle('go', Boolean(go));
    this.el.lamps.forEach((lamp, i) => lamp.classList.toggle('on', go || i < litCount));
    this.el.countdownWord.hidden = !go;
  }

  hideLights() {
    this.el.lights.hidden = true;
    this.el.countdownWord.hidden = true;
  }

  showBanner(text, ms = 2200, kind = '') {
    if (!text) return;
    this.el.banner.textContent = text;
    this.el.banner.className = kind;
    this.el.banner.hidden = false;
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { this.el.banner.hidden = true; }, ms);
  }

  setHintVisible(visible) {
    this.el.hint.style.display = visible ? '' : 'none';
  }

  // Minimap: the whole circuit outline, the finish tick, rival dots and a
  // player arrow. Path is cached per track.
  prepareMinimap(spline) {
    const samples = spline.samples;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of samples) {
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
    }
    const scale = Math.min(140 / (maxX - minX), 140 / (maxZ - minZ));
    this.minimapPath = samples.filter((_, i) => i % 6 === 0).map((s) => ({
      x: 74 + (s.x - (minX + maxX) / 2) * scale,
      y: 74 + (s.z - (minZ + maxZ) / 2) * scale,
    }));
    const start = spline.frameAtDistance(0);
    this.minimapStart = {
      x: 74 + (start.x - (minX + maxX) / 2) * scale,
      y: 74 + (start.z - (minZ + maxZ) / 2) * scale,
    };
    this.minimapToMap = (x, z) => ({
      x: 74 + (x - (minX + maxX) / 2) * scale,
      y: 74 + (z - (minZ + maxZ) / 2) * scale,
    });
  }

  drawMinimap(cars, playerState) {
    if (!this.minimapPath || !this.minimapToMap) return;
    const ctx = this.el.minimap.getContext('2d');
    ctx.clearRect(0, 0, 148, 148);
    ctx.beginPath();
    this.minimapPath.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    if (this.minimapStart) {
      ctx.fillStyle = '#ffd75e';
      ctx.fillRect(this.minimapStart.x - 4, this.minimapStart.y - 2, 8, 4);
    }
    for (const car of cars) {
      const p = this.minimapToMap(car.state.x, car.state.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, car.isPlayer ? 4 : 3, 0, Math.PI * 2);
      ctx.fillStyle = car.isPlayer ? '#7dff9a' : '#ff8a7a';
      ctx.fill();
    }
    const pp = this.minimapToMap(playerState.x, playerState.z);
    ctx.save();
    ctx.translate(pp.x, pp.y);
    ctx.rotate(Math.atan2(Math.sin(playerState.heading), Math.cos(playerState.heading)) * 0 + Math.atan2(Math.cos(playerState.heading), -Math.sin(playerState.heading)) + Math.PI);
    ctx.fillStyle = '#7dff9a';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4, 5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  buildGarage(selectedCarId, selectedTrackId, onChange) {
    const carRow = $('garage-cars');
    const trackRow = $('garage-tracks');
    carRow.innerHTML = '';
    trackRow.innerHTML = '';
    for (const car of CAR_SPECS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `card${car.id === selectedCarId ? ' selected' : ''}`;
      const color = `#${car.bodyColor.toString(16).padStart(6, '0')}`;
      card.innerHTML = `<div class="swatch" style="background:${color}"></div><h3>${car.name}</h3><p>${car.description}</p>` +
        statRow('TOP SPEED', car.ratings.topSpeed) + statRow('ACCEL', car.ratings.acceleration) +
        statRow('CORNER', car.ratings.cornering) + statRow('DRIFT', car.ratings.drift);
      card.addEventListener('click', () => onChange({ carId: car.id }));
      carRow.appendChild(card);
    }
    for (const track of TRACK_SPECS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `card${track.id === selectedTrackId ? ' selected' : ''}`;
      card.innerHTML = `<h3>${track.name}</h3><p>Signature corner: ${track.signatureCorner}. ${track.laps} laps.</p>` +
        `<div class="stat"><span>CIRCUIT</span><span>${track.shortName}</span></div>`;
      card.addEventListener('click', () => onChange({ trackId: track.id }));
      trackRow.appendChild(card);
    }
  }

  renderResults(results, playerEntry, note) {
    const tbody = document.querySelector('#results-table tbody');
    tbody.innerHTML = '';
    const winner = results[0];
    for (const row of results) {
      const tr = document.createElement('tr');
      if (row.isPlayer) tr.className = 'player';
      const gap = row.position === 1 || row.totalMs == null || !winner || winner.totalMs == null
        ? '—'
        : formatGap(row.totalMs - winner.totalMs);
      tr.innerHTML = `<td>${row.position}</td><td>${row.name}</td><td>${row.finished ? formatRaceTime(row.totalMs) : 'DNF'}</td><td>${formatRaceTime(row.bestLapMs)}</td><td>${gap}</td>`;
      tbody.appendChild(tr);
    }
    $('results-title').textContent = playerEntry && results[0] && results[0].isPlayer ? 'VICTORY — 1ST PLACE' : 'RESULTS';
    $('results-note').textContent = note ?? '';
  }
}

function statRow(label, value) {
  const bars = '●'.repeat(value) + '○'.repeat(5 - value);
  return `<div class="stat"><span>${label}</span><span>${bars}</span></div>`;
}

export function ordinal(n) {
  return ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH'][n - 1] ?? `${n}TH`;
}
