const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const ui = {
  level: document.getElementById("level"),
  armor: document.getElementById("armor"),
  weaponName: document.getElementById("weaponName"),
  playerHp: document.getElementById("playerHp"),
  enemyHp: document.getElementById("enemyHp"),
  ammo: document.getElementById("ammo"),
  status: document.getElementById("status"),
  instructions: document.getElementById("instructions"),
  startBtn: document.getElementById("startBtn"),
  soundBtn: document.getElementById("soundBtn")
};

const map = [
  "1111111111111111",
  "1000000000000001",
  "1000011111000001",
  "1000000001000001",
  "1000000001000001",
  "1000110001000001",
  "1000000000000001",
  "1000000011110001",
  "1000000000000001",
  "1001110000000001",
  "1000000000000001",
  "1000000111000001",
  "1000000000000001",
  "1000000000000001",
  "1000000000000001",
  "1111111111111111"
];

const player = {
  x: 2.5,
  y: 2.5,
  angle: 0.2,
  hp: 100,
  armor: 0,
  immunityTimer: 0,
  clip: 24,
  reserveAmmo: 72,
  maxAmmo: 24,
  speed: 3.6,
  turnSpeed: 2.7,
  weaponIndex: 0
};

const enemies = [];
const ammoPickups = [];

const keys = {
  ArrowUp: false,
  ArrowDown: false,
  ArrowLeft: false,
  ArrowRight: false
};

const particles = [];
let gameRunning = false;
let gameOver = false;
let canShoot = true;
let reloadTimer = 0;
let muzzleFlashTimer = 0;
let viewBob = 0;
let timeSec = 0;
let lastTime = performance.now();
let level = 1;
let levelAdvancePending = false;

const weapons = [
  { name: "Ranger", damageMin: 14, damageMax: 26, fireDelay: 140, mag: 24, spread: 0.11 },
  { name: "Viper AR", damageMin: 10, damageMax: 17, fireDelay: 90, mag: 36, spread: 0.13 },
  { name: "Thunder", damageMin: 24, damageMax: 36, fireDelay: 210, mag: 18, spread: 0.1 }
];

const FOV = Math.PI / 3;
const MAX_DIST = 24;

const audioFx = {
  ctx: null,
  enabled: true
};

function ensureAudio() {
  if (audioFx.ctx || !audioFx.enabled) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioFx.ctx = new Ctx();
}

function tone(freq, dur, type, gain, ramp) {
  if (!audioFx.enabled) return;
  ensureAudio();
  if (!audioFx.ctx) return;
  const t = audioFx.ctx.currentTime;
  const osc = audioFx.ctx.createOscillator();
  const amp = audioFx.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (ramp) osc.frequency.exponentialRampToValueAtTime(Math.max(30, ramp), t + dur);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(audioFx.ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function playSound(name) {
  if (name === "shoot") {
    tone(220, 0.08, "square", 0.1, 80);
    tone(100, 0.12, "triangle", 0.08, 55);
  } else if (name === "hit") {
    tone(720, 0.06, "sawtooth", 0.05, 260);
  } else if (name === "enemyHit") {
    tone(140, 0.18, "square", 0.09, 75);
  } else if (name === "reload") {
    tone(480, 0.07, "triangle", 0.04, 240);
    setTimeout(() => tone(680, 0.07, "triangle", 0.04, 300), 80);
  } else if (name === "win") {
    tone(523, 0.1, "sine", 0.06, 523);
    setTimeout(() => tone(659, 0.1, "sine", 0.06, 659), 120);
    setTimeout(() => tone(784, 0.16, "sine", 0.06, 784), 240);
  } else if (name === "lose") {
    tone(300, 0.14, "sawtooth", 0.06, 180);
    setTimeout(() => tone(210, 0.2, "sawtooth", 0.06, 110), 120);
  }
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function isWall(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (iy < 0 || iy >= map.length || ix < 0 || ix >= map[0].length) return true;
  return map[iy][ix] === "1";
}

function normalizeAngle(a) {
  while (a < -Math.PI) a += Math.PI * 2;
  while (a > Math.PI) a -= Math.PI * 2;
  return a;
}

function castRay(angle) {
  const step = 0.02;
  let d = 0;
  while (d < MAX_DIST) {
    d += step;
    const rx = player.x + Math.cos(angle) * d;
    const ry = player.y + Math.sin(angle) * d;
    if (isWall(rx, ry)) {
      const fx = rx - Math.floor(rx);
      const fy = ry - Math.floor(ry);
      const tex = Math.abs(Math.abs(fx - 0.5) > Math.abs(fy - 0.5) ? fx : fy);
      return { distance: d, tex };
    }
  }
  return { distance: MAX_DIST, tex: 0 };
}

function setStatus(message) {
  ui.status.textContent = message;
}

function updateHud() {
  ui.level.textContent = String(level);
  ui.armor.textContent = String(Math.max(0, Math.ceil(player.armor)));
  ui.weaponName.textContent = weapons[player.weaponIndex].name;
  ui.playerHp.textContent = String(Math.max(0, Math.ceil(player.hp)));
  const aliveEnemies = enemies.filter((e) => e.alive);
  const totalEnemyHp = aliveEnemies.reduce((sum, e) => sum + Math.max(0, e.hp), 0);
  ui.enemyHp.textContent = `${aliveEnemies.length} | ${Math.ceil(totalEnemyHp)}`;
  ui.ammo.textContent = `${player.clip}/${player.reserveAmmo}`;
}

function getAmmoCap() {
  return player.maxAmmo * 4 + level * 6;
}

function isBossLevel(lvl) {
  return lvl % 5 === 0;
}

function enemyStatsForLevel(currentLevel) {
  const boss = isBossLevel(currentLevel);
  const hpScale = boss ? 2.2 : 1;
  const speedScale = boss ? 0.85 : 1;
  const dmgScale = boss ? 1.45 : 1;
  return {
    hp: (90 + currentLevel * 28) * hpScale,
    speed: (1.6 + currentLevel * 0.13) * speedScale,
    minDamage: (6 + currentLevel * 0.9) * dmgScale,
    maxDamage: (10 + currentLevel * 1.2) * dmgScale
  };
}

function randomOpenPosition() {
  for (let i = 0; i < 50; i += 1) {
    const x = 1.5 + Math.random() * (map[0].length - 3);
    const y = 1.5 + Math.random() * (map.length - 3);
    if (isWall(x, y)) continue;
    if (Math.hypot(x - player.x, y - player.y) < 5) continue;
    return { x, y };
  }
  return { x: 12.5, y: 12.5 };
}

function spawnEnemiesForLevel() {
  const stats = enemyStatsForLevel(level);
  enemies.length = 0;

  if (isBossLevel(level)) {
    const pos = randomOpenPosition();
    enemies.push({
      x: pos.x,
      y: pos.y,
      hp: stats.hp * 2.1,
      speed: stats.speed * 0.88,
      attackCooldown: 0.45,
      alive: true,
      hitFlash: 0,
      stride: Math.random() * Math.PI * 2,
      type: "boss",
      size: 1.35
    });

    const adds = Math.min(1 + Math.floor(level / 10), 3);
    for (let i = 0; i < adds; i += 1) {
      const addPos = randomOpenPosition();
      enemies.push({
        x: addPos.x,
        y: addPos.y,
        hp: stats.hp * 0.55,
        speed: stats.speed * 1.15,
        attackCooldown: 0.7 + Math.random() * 0.4,
        alive: true,
        hitFlash: 0,
        stride: Math.random() * Math.PI * 2,
        type: "grunt",
        size: 0.92
      });
    }
    return;
  }

  const count = Math.min(2 + Math.floor((level - 1) / 2), 7);
  for (let i = 0; i < count; i += 1) {
    const pos = randomOpenPosition();
    enemies.push({
      x: pos.x,
      y: pos.y,
      hp: stats.hp * (0.85 + Math.random() * 0.35),
      speed: stats.speed * (0.9 + Math.random() * 0.25),
      attackCooldown: 0.5 + Math.random(),
      alive: true,
      hitFlash: 0,
      stride: Math.random() * Math.PI * 2,
      type: "grunt",
      size: 1
    });
  }
}

function spawnAmmoPickupsForLevel() {
  ammoPickups.length = 0;
  const count = 3 + Math.floor(level / 2);
  for (let i = 0; i < count; i += 1) {
    const pos = randomOpenPosition();
    ammoPickups.push({
      x: pos.x,
      y: pos.y,
      amount: 10 + Math.floor(Math.random() * 20) + level * 2,
      alive: true,
      bob: Math.random() * Math.PI * 2
    });
  }
}

function applyDropReward() {
  if (isBossLevel(level)) {
    player.immunityTimer += 7;
    player.armor = Math.min(150, player.armor + 45);
    player.hp = Math.min(140, player.hp + 38);
    player.reserveAmmo = Math.min(getAmmoCap() + 45, player.reserveAmmo + 75);
    if (player.weaponIndex < weapons.length - 1) {
      player.weaponIndex += 1;
      player.maxAmmo = weapons[player.weaponIndex].mag;
      player.clip = player.maxAmmo;
    }
    setStatus(`Boss level ${level} cleared! Legendary supply drop acquired.`);
    return;
  }

  const roll = Math.random();
  if (roll < 0.2) {
    player.immunityTimer += 4;
    setStatus(`Level ${level} cleared: +4s immunity drop!`);
  } else if (roll < 0.5) {
    player.armor = Math.min(120, player.armor + 20 + level * 2);
    setStatus(`Level ${level} cleared: armor drop +${20 + level * 2}.`);
  } else if (roll < 0.75) {
    player.hp = Math.min(120, player.hp + 26);
    setStatus(`Level ${level} cleared: medkit drop +26 HP.`);
  } else if (player.weaponIndex < weapons.length - 1) {
    player.weaponIndex += 1;
    player.maxAmmo = weapons[player.weaponIndex].mag;
    player.clip = player.maxAmmo;
    player.reserveAmmo = Math.min(getAmmoCap(), player.reserveAmmo + player.maxAmmo);
    setStatus(`Level ${level} cleared: new weapon ${weapons[player.weaponIndex].name}!`);
  } else {
    player.reserveAmmo = Math.min(getAmmoCap(), player.reserveAmmo + 28);
    setStatus(`Level ${level} cleared: ammo crate drop.`);
  }
}

function advanceLevel() {
  applyDropReward();
  level += 1;
  levelAdvancePending = false;
  player.immunityTimer += 1.2;
  spawnEnemiesForLevel();
  spawnAmmoPickupsForLevel();
}

function spawnBurst(count, color) {
  for (let i = 0; i < count; i += 1) {
    particles.push({
      x: canvas.width / 2 + (Math.random() - 0.5) * 40,
      y: canvas.height / 2 + (Math.random() - 0.5) * 40,
      vx: (Math.random() - 0.5) * 180,
      vy: (Math.random() - 0.5) * 180,
      life: 0.2 + Math.random() * 0.2,
      maxLife: 0.35,
      color
    });
  }
}

function startGame() {
  ensureAudio();
  if (gameOver) {
    level = 1;
    player.hp = 100;
    player.armor = 0;
    player.immunityTimer = 0;
    player.weaponIndex = 0;
    player.maxAmmo = weapons[0].mag;
    player.clip = player.maxAmmo;
    player.reserveAmmo = player.maxAmmo * 3;
    levelAdvancePending = false;
    gameOver = false;
  }
  ui.instructions.style.display = "none";
  gameRunning = true;
  spawnEnemiesForLevel();
  spawnAmmoPickupsForLevel();
  setStatus(isBossLevel(level) ? "Boss fight started! Defeat the commander." : "Fight started. Hunt the enemy bot.");
}

ui.startBtn.addEventListener("click", startGame);
ui.soundBtn.addEventListener("click", () => {
  audioFx.enabled = !audioFx.enabled;
  if (audioFx.ctx && !audioFx.enabled) {
    audioFx.ctx.suspend();
  } else if (audioFx.ctx && audioFx.enabled) {
    audioFx.ctx.resume();
  }
  ui.soundBtn.textContent = audioFx.enabled ? "Sound: ON" : "Sound: OFF";
});

document.addEventListener("keydown", (e) => {
  if (e.key in keys) {
    keys[e.key] = true;
    e.preventDefault();
  }
  if (e.key.toLowerCase() === "m") {
    ui.soundBtn.click();
  }
  if (e.key.toLowerCase() === "r" && reloadTimer <= 0 && player.clip < player.maxAmmo && player.reserveAmmo > 0) {
    reloadTimer = 1.2;
    setStatus("Reloading...");
    playSound("reload");
  }
  if (e.key === " ") {
    shoot();
    e.preventDefault();
  }
});

document.addEventListener("keyup", (e) => {
  if (e.key in keys) keys[e.key] = false;
});

document.addEventListener("mousedown", (e) => {
  if (e.button === 0) shoot();
});

function tryMove(nx, ny) {
  if (!isWall(nx, player.y)) player.x = nx;
  if (!isWall(player.x, ny)) player.y = ny;
}

function updatePlayer(dt) {
  if (keys.ArrowLeft) player.angle -= player.turnSpeed * dt;
  if (keys.ArrowRight) player.angle += player.turnSpeed * dt;

  let move = 0;
  if (keys.ArrowUp) move += 1;
  if (keys.ArrowDown) move -= 1;

  if (move !== 0) {
    const dist = move * player.speed * dt;
    const nx = player.x + Math.cos(player.angle) * dist;
    const ny = player.y + Math.sin(player.angle) * dist;
    tryMove(nx, ny);
    viewBob += dt * 11;
  } else {
    viewBob += dt * 2;
  }
}

function canSeePlayer(enemyRef) {
  const dx = player.x - enemyRef.x;
  const dy = player.y - enemyRef.y;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(5, Math.floor(dist / 0.15));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    if (isWall(enemyRef.x + dx * t, enemyRef.y + dy * t)) return false;
  }
  return true;
}

function updateEnemies(dt) {
  for (const enemyRef of enemies) {
    if (!enemyRef.alive) continue;
    enemyRef.hitFlash = Math.max(0, enemyRef.hitFlash - dt * 4);

    const dx = player.x - enemyRef.x;
    const dy = player.y - enemyRef.y;
    const dist = Math.hypot(dx, dy);
    const sees = canSeePlayer(enemyRef);

    if (dist > 0.001) {
      const ux = dx / dist;
      const uy = dy / dist;
      if (dist > 1.7 && sees) {
        const ex = enemyRef.x + ux * enemyRef.speed * dt;
        const ey = enemyRef.y + uy * enemyRef.speed * dt;
        if (!isWall(ex, enemyRef.y)) enemyRef.x = ex;
        if (!isWall(enemyRef.x, ey)) enemyRef.y = ey;
        enemyRef.stride += dt * 9;
      } else {
        enemyRef.stride += dt * 2;
      }
    }

    enemyRef.attackCooldown -= dt;
    if (dist < 7 && enemyRef.attackCooldown <= 0 && sees) {
      enemyRef.attackCooldown = enemyRef.type === "boss" ? 0.42 + Math.random() * 0.3 : 0.65 + Math.random() * 0.45;
      const stats = enemyStatsForLevel(level);
      let incoming = stats.minDamage + Math.random() * (stats.maxDamage - stats.minDamage);
      if (enemyRef.type === "boss") incoming *= 1.28;
      if (player.immunityTimer > 0) incoming = 0;
      if (incoming > 0 && player.armor > 0) {
        const absorbed = Math.min(player.armor, incoming * 0.6);
        player.armor -= absorbed;
        incoming -= absorbed;
      }
      player.hp -= incoming;
      setStatus("Enemy landed a shot!");
      playSound("enemyHit");
      spawnBurst(10, "255,80,80");
      if (player.hp <= 0) {
        player.hp = 0;
        gameOver = true;
        gameRunning = false;
        ui.instructions.style.display = "grid";
        ui.instructions.querySelector("h1").textContent = "Defeat";
        setStatus("You lost.");
        playSound("lose");
      }
    }
  }
}

function shoot() {
  if (!gameRunning || gameOver || enemies.every((e) => !e.alive)) return;
  if (!canShoot || reloadTimer > 0 || player.clip <= 0) {
    if (player.clip <= 0 && reloadTimer <= 0) setStatus("Out of ammo! Press R.");
    return;
  }

  const weapon = weapons[player.weaponIndex];
  canShoot = false;
  muzzleFlashTimer = 0.08;
  setTimeout(() => {
    canShoot = true;
  }, weapon.fireDelay);

  player.clip -= 1;
  playSound("shoot");
  spawnBurst(8, "255,220,100");

  let target = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const enemyRef of enemies) {
    if (!enemyRef.alive) continue;
    const dx = enemyRef.x - player.x;
    const dy = enemyRef.y - player.y;
    const dist = Math.hypot(dx, dy);
    const enemyAngle = Math.atan2(dy, dx);
    const angleDiff = normalizeAngle(enemyAngle - player.angle);
    const visible = Math.abs(angleDiff) < weapon.spread;
    const clearLine = dist <= castRay(player.angle + angleDiff).distance + 0.15;
    if (!visible || !clearLine || dist >= 16) continue;
    const score = Math.abs(angleDiff) * 8 + dist * 0.1;
    if (score < bestScore) {
      bestScore = score;
      target = enemyRef;
    }
  }

  if (target) {
    target.hp -= weapon.damageMin + Math.random() * (weapon.damageMax - weapon.damageMin);
    target.hitFlash = 1;
    setStatus("Direct hit!");
    playSound("hit");
    spawnBurst(14, "255,90,90");
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      const aliveCount = enemies.filter((e) => e.alive).length;
      if (aliveCount === 0 && !levelAdvancePending) {
        levelAdvancePending = true;
          setStatus(
            isBossLevel(level)
              ? `Boss defeated! Advancing to level ${level + 1}...`
              : `Wave cleared! Advancing to level ${level + 1}...`
          );
        playSound("win");
        setTimeout(() => {
          if (!gameOver) advanceLevel();
        }, 1200);
      }
    }
  } else {
    setStatus("Missed shot.");
  }
}

function updateAmmoPickups(dt) {
  for (const pickup of ammoPickups) {
    if (!pickup.alive) continue;
    pickup.bob += dt * 4;
    const dist = Math.hypot(player.x - pickup.x, player.y - pickup.y);
    if (dist < 0.65) {
      pickup.alive = false;
      player.reserveAmmo = Math.min(getAmmoCap(), player.reserveAmmo + pickup.amount);
      setStatus(`Picked up +${pickup.amount} ammo.`);
      spawnBurst(12, "120,220,255");
    }
  }
}

function drawBackground(w, h, bobOffset) {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.55);
  sky.addColorStop(0, "#6aa8ff");
  sky.addColorStop(1, "#22324f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, bobOffset, w, h * 0.55);

  const floor = ctx.createLinearGradient(0, h * 0.55 + bobOffset, 0, h + bobOffset);
  floor.addColorStop(0, "#3c3a40");
  floor.addColorStop(1, "#15161a");
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.55 + bobOffset, w, h);
}

function drawWalls(w, h, bobOffset) {
  for (let x = 0; x < w; x += 2) {
    const rayAngle = player.angle - FOV / 2 + (x / w) * FOV;
    const hit = castRay(rayAngle);
    const corrected = hit.distance * Math.cos(rayAngle - player.angle);
    const wallHeight = Math.min(h, (h * 0.92) / Math.max(0.0001, corrected));
    const y = (h - wallHeight) / 2 + bobOffset;
    const light = Math.max(35, 220 - corrected * 18);

    const tile = Math.floor(hit.tex * 8) % 2;
    const brickShade = tile === 0 ? 0 : -22;
    ctx.fillStyle = `rgb(${light + brickShade},${light - 24 + brickShade},${light - 34 + brickShade})`;
    ctx.fillRect(x, y, 2, wallHeight);

    if (wallHeight > 45) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.4, corrected / MAX_DIST)})`;
      ctx.fillRect(x, y, 2, wallHeight);
    }
  }
}

function drawEnemyBody(sx, sy, size, sideLight, walk, hurtMix, isBoss) {
  function mixColor(normal, hurt) {
    return hurtMix > 0 ? hurt : normal;
  }

  const armor = isBoss
    ? mixColor(
        `rgb(${Math.floor(140 * sideLight)},${Math.floor(78 * sideLight)},${Math.floor(152 * sideLight)})`,
        `rgb(${Math.floor(210 * sideLight)},${Math.floor(130 * sideLight)},${Math.floor(130 * sideLight)})`
      )
    : mixColor(
        `rgb(${Math.floor(88 * sideLight)},${Math.floor(102 * sideLight)},${Math.floor(120 * sideLight)})`,
        `rgb(${Math.floor(170 * sideLight)},${Math.floor(130 * sideLight)},${Math.floor(130 * sideLight)})`
      );
  const cloth = mixColor(
    `rgb(${Math.floor(46 * sideLight)},${Math.floor(56 * sideLight)},${Math.floor(72 * sideLight)})`,
    `rgb(${Math.floor(120 * sideLight)},${Math.floor(88 * sideLight)},${Math.floor(88 * sideLight)})`
  );
  const skin = mixColor(
    `rgb(${Math.floor(209 * sideLight)},${Math.floor(172 * sideLight)},${Math.floor(144 * sideLight)})`,
    `rgb(${Math.floor(230 * sideLight)},${Math.floor(155 * sideLight)},${Math.floor(155 * sideLight)})`
  );

  const torsoX = sx + size * 0.33;
  const torsoY = sy + size * 0.33;
  const torsoW = size * 0.34;
  const torsoH = size * 0.37;
  const shoulderY = torsoY + size * 0.04;

  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(sx + size * 0.28, sy + size * 0.82, size * 0.44, size * 0.08);

  ctx.fillStyle = cloth;
  ctx.fillRect(sx + size * 0.36, sy + size * 0.68 + walk, size * 0.1, size * 0.22);
  ctx.fillRect(sx + size * 0.54, sy + size * 0.68 - walk, size * 0.1, size * 0.22);

  ctx.fillStyle = armor;
  ctx.fillRect(torsoX, torsoY, torsoW, torsoH);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(torsoX + size * 0.02, torsoY + size * 0.02, torsoW * 0.25, torsoH * 0.75);

  ctx.fillStyle = cloth;
  ctx.fillRect(sx + size * 0.25, shoulderY + walk * 0.6, size * 0.09, size * 0.27);
  ctx.fillRect(sx + size * 0.66, shoulderY - walk * 0.6, size * 0.09, size * 0.27);

  ctx.fillStyle = skin;
  ctx.fillRect(sx + size * 0.26, shoulderY + size * 0.25 + walk * 0.6, size * 0.07, size * 0.07);
  ctx.fillRect(sx + size * 0.67, shoulderY + size * 0.25 - walk * 0.6, size * 0.07, size * 0.07);

  ctx.fillStyle = isBoss ? "#4e2a59" : "#2a2f39";
  ctx.fillRect(sx + size * 0.42, sy + size * 0.5, size * 0.38, size * 0.06);
  ctx.fillStyle = isBoss ? "#2e1634" : "#14181f";
  ctx.fillRect(sx + size * 0.74, sy + size * 0.48, size * 0.11, size * 0.03);

  ctx.fillStyle = skin;
  ctx.fillRect(sx + size * 0.39, sy + size * 0.18, size * 0.22, size * 0.16);
  ctx.fillStyle = "#3a3f4a";
  ctx.fillRect(sx + size * 0.37, sy + size * 0.14, size * 0.26, size * 0.07);
  ctx.fillStyle = "#12151a";
  ctx.fillRect(sx + size * 0.43, sy + size * 0.23, size * 0.05, size * 0.03);
  ctx.fillRect(sx + size * 0.52, sy + size * 0.23, size * 0.05, size * 0.03);
  ctx.fillStyle = isBoss ? "#ff65c0" : "#8c3f3f";
  ctx.fillRect(sx + size * 0.47, sy + size * 0.28, size * 0.06, size * 0.02);
}

function drawEnemies(w, h, bobOffset) {
  const projected = [];
  for (const enemyRef of enemies) {
    if (!enemyRef.alive) continue;
    const dx = enemyRef.x - player.x;
    const dy = enemyRef.y - player.y;
    const dist = Math.hypot(dx, dy);
    const enemyAngle = normalizeAngle(Math.atan2(dy, dx) - player.angle);
    if (Math.abs(enemyAngle) >= FOV / 2) continue;

    const wallDist = castRay(player.angle + enemyAngle).distance;
    if (dist > wallDist + 0.1) continue;

    const scale = enemyRef.size || 1;
    const size = Math.min(h * 0.72, ((h * 0.78) / Math.max(0.2, dist)) * scale);
    const sx = w / 2 + (enemyAngle / (FOV / 2)) * (w / 2) - size / 2;
    const sy = h / 2 - size / 2 + bobOffset;
    const walk = Math.sin(enemyRef.stride) * size * 0.04;
    const sideLight = Math.max(0.5, 1 - Math.abs(enemyAngle) / (FOV / 2) * 0.45);
    projected.push({
      sx,
      sy,
      size,
      sideLight,
      walk,
      hurtMix: enemyRef.hitFlash,
      dist,
      isBoss: enemyRef.type === "boss"
    });
  }

  projected.sort((a, b) => b.dist - a.dist);
  for (const p of projected) {
    drawEnemyBody(p.sx, p.sy, p.size, p.sideLight, p.walk, p.hurtMix, p.isBoss);
  }
}

function drawWeapon(w, h) {
  const recoil = muzzleFlashTimer > 0 ? 18 : 0;
  const bob = Math.sin(viewBob) * 6;
  const wx = w / 2 - 120;
  const wy = h - 150 + bob + recoil;

  ctx.fillStyle = "#d8b499";
  ctx.fillRect(wx + 18, wy + 55, 68, 34);
  ctx.fillRect(wx + 154, wy + 55, 68, 34);

  ctx.fillStyle = "#2e3744";
  ctx.fillRect(wx, wy, 240, 120);
  ctx.fillStyle = "#778192";
  ctx.fillRect(wx + 90, wy - 25, 60, 40);
  ctx.fillStyle = "#151a21";
  ctx.fillRect(wx + 100, wy - 45, 40, 24);
  ctx.fillStyle = "#232a34";
  ctx.fillRect(wx + 84, wy + 18, 72, 24);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(wx + 95, wy - 20, 15, 105);

  if (muzzleFlashTimer > 0) {
    ctx.fillStyle = "rgba(255,220,120,0.9)";
    ctx.beginPath();
    ctx.moveTo(w / 2 - 8, wy - 46);
    ctx.lineTo(w / 2 + 8, wy - 46);
    ctx.lineTo(w / 2, wy - 82);
    ctx.closePath();
    ctx.fill();
  }
}

function drawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 100 * dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = `rgba(${p.color},${alpha})`;
    ctx.fillRect(p.x, p.y, 3, 3);
  }
}

function drawMinimap(w, h) {
  const size = 140;
  const px = w - size - 14;
  const py = h - size - 14;
  ctx.fillStyle = "rgba(5,8,12,0.65)";
  ctx.fillRect(px, py, size, size);
  const cell = size / map.length;

  for (let y = 0; y < map.length; y += 1) {
    for (let x = 0; x < map[0].length; x += 1) {
      if (map[y][x] === "1") {
        ctx.fillStyle = "#657386";
        ctx.fillRect(px + x * cell, py + y * cell, cell, cell);
      }
    }
  }
  for (const enemyRef of enemies) {
    if (!enemyRef.alive) continue;
    if (enemyRef.type === "boss") {
      ctx.fillStyle = "#ff3ed1";
      ctx.fillRect(px + enemyRef.x * cell - 3, py + enemyRef.y * cell - 3, 6, 6);
    } else {
      ctx.fillStyle = "#ff6464";
      ctx.fillRect(px + enemyRef.x * cell - 2, py + enemyRef.y * cell - 2, 4, 4);
    }
  }

  for (const pickup of ammoPickups) {
    if (!pickup.alive) continue;
    ctx.fillStyle = "#6cc4ff";
    ctx.fillRect(px + pickup.x * cell - 1.5, py + pickup.y * cell - 1.5, 3, 3);
  }
  ctx.fillStyle = "#6fffb0";
  ctx.fillRect(px + player.x * cell - 2, py + player.y * cell - 2, 4, 4);
  ctx.strokeStyle = "#6fffb0";
  ctx.beginPath();
  ctx.moveTo(px + player.x * cell, py + player.y * cell);
  ctx.lineTo(
    px + (player.x + Math.cos(player.angle) * 0.9) * cell,
    py + (player.y + Math.sin(player.angle) * 0.9) * cell
  );
  ctx.stroke();
}

function render3D(dt) {
  const w = canvas.width;
  const h = canvas.height;
  const bobOffset = Math.sin(viewBob) * 3;

  drawBackground(w, h, bobOffset);
  drawWalls(w, h, bobOffset);
  drawEnemies(w, h, bobOffset);
  drawWeapon(w, h);
  drawParticles(dt);
  drawMinimap(w, h);

  if (muzzleFlashTimer > 0) {
    ctx.fillStyle = "rgba(255,220,130,0.18)";
    ctx.fillRect(0, 0, w, h);
  }

  if (player.immunityTimer > 0) {
    const glow = 0.05 + 0.04 * Math.sin(timeSec * 14);
    ctx.fillStyle = `rgba(120,220,255,${glow})`;
    ctx.fillRect(0, 0, w, h);
  }

  if (isBossLevel(level)) {
    const pulse = 0.06 + 0.03 * Math.sin(timeSec * 6);
    ctx.fillStyle = `rgba(255,60,200,${pulse})`;
    ctx.fillRect(0, 0, w, h);
  }
}

function updateSystems(dt) {
  if (!gameRunning || gameOver) return;

  updatePlayer(dt);
  updateEnemies(dt);
  updateAmmoPickups(dt);

  if (reloadTimer > 0) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      const need = player.maxAmmo - player.clip;
      const take = Math.min(need, player.reserveAmmo);
      player.clip += take;
      player.reserveAmmo -= take;
      setStatus("Reload complete.");
    }
  }
  if (muzzleFlashTimer > 0) muzzleFlashTimer -= dt;
  if (player.immunityTimer > 0) player.immunityTimer -= dt;
  timeSec += dt;
}

function loop(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  updateSystems(dt);
  render3D(dt);
  updateHud();
  requestAnimationFrame(loop);
}

resize();
window.addEventListener("resize", resize);
updateHud();
requestAnimationFrame(loop);
