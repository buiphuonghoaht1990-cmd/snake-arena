const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/manifest.json', (req, res) => res.sendFile(path.join(__dirname, 'manifest.json')));
app.get('/sw.js', (req, res) => res.sendFile(path.join(__dirname, 'sw.js')));
app.get('/icon.png', (req, res) => res.sendFile(path.join(__dirname, 'icon.png')));

const DB_FILE = path.join(__dirname, 'snake_rank.json');
let rankDB = {};
if (fs.existsSync(DB_FILE)) { try { rankDB = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {} }
function saveRank() { try { fs.writeFileSync(DB_FILE, JSON.stringify(rankDB, null, 2)); } catch (e) {} }

function addRank(name, pts) {
  const clean = (name || 'Rắn Chúa').trim().slice(0, 14);
  if (!rankDB[clean]) rankDB[clean] = { name: clean, rank: 0, bestLen: 18 };
  rankDB[clean].rank += pts;
  saveRank();
  io.emit('rank-update', Object.values(rankDB));
}

function updateBestLen(name, len) {
  const clean = (name || 'Rắn Chúa').trim().slice(0, 14);
  if (!rankDB[clean]) rankDB[clean] = { name: clean, rank: 0, bestLen: 18 };
  if (len > rankDB[clean].bestLen) { rankDB[clean].bestLen = Math.floor(len); saveRank(); }
}

const MAP_R = 1200;
const COLORS = ['#00f5d4', '#ff0055', '#ffd700', '#ff9f1c', '#a855f7', '#00b4d8', '#2ecc71'];
const arenas = {
  bot: { snakes: {}, foods: new Array(), foodId: 1 },
  online: { snakes: {}, foods: new Array(), foodId: 1 }
};

function createSafeSnake(ar, id, name, isBot = false, skin = 1) {
  let sx = 0, sy = 0;
  const others = Object.values(ar.snakes).filter(s => !s.dead && s.id !== id && s.body && s.body[0]);
  for (let attempt = 0; attempt < 30; attempt++) {
    sx = (Math.random() - 0.5) * MAP_R * 1.4;
    sy = (Math.random() - 0.5) * MAP_R * 1.4;
    const tooClose = others.some(o => Math.hypot(sx - o.body[0].x, sy - o.body[0].y) < 280);
    if (!tooClose) break;
  }
  const body = [];
  for (let i = 0; i < 18; i++) body.push({ x: sx - i * 6, y: sy });
  const ang = Math.atan2(-sy, -sx);
  return { id, name, isBot, body, angle: ang, targetAngle: ang, score: 18, boost: false, dead: false, color: COLORS[Math.floor(Math.random() * COLORS.length)], skin };
}
function spawnFood(ar, x, y, val = 1, col = null) {
  ar.foods.push({
    id: ar.foodId++,
    x: x ?? (Math.random() - 0.5) * MAP_R * 1.7,
    y: y ?? (Math.random() - 0.5) * MAP_R * 1.7,
    val, createdAt: Date.now(),
    color: col || COLORS[Math.floor(Math.random() * COLORS.length)]
  });
}

function createSnake(id, name, isBot = false, skin = 1) {
  const sx = (Math.random() - 0.5) * MAP_R * 1.2, sy = (Math.random() - 0.5) * MAP_R * 1.2;
  const body = new Array();
  for (let i = 0; i < 18; i++) body.push({ x: sx - i * 6, y: sy });
  return {
    id, name, isBot, body, angle: Math.random() * Math.PI * 2, targetAngle: 0,
    score: 18, boost: false, dead: false, skin,
    color: COLORS[Math.floor(Math.random() * COLORS.length)]
  };
}

for (let i = 0; i < 70; i++) { spawnFood(arenas.bot); spawnFood(arenas.online); }
for (let i = 1; i <= 15; i++) arenas.bot.snakes['bot_' + i] = createSnake('bot_' + i, 'Rắn Bot #' + i, true);

function killSnake(ar, mode, s) {
  if (s.dead) return;
  s.dead = true;
    const step = Math.max(10, Math.floor(s.body.length / 8));
  for (let i = 0; i < s.body.length; i += step) {
    spawnFood(ar, s.body[i].x + (Math.random() - 0.5) * 90, s.body[i].y + (Math.random() - 0.5) * 90, 5, s.color);
  }
  if (s.isBot) setTimeout(() => { ar.snakes[s.id] = createSnake(s.id, s.name, true); }, 2500);
}

setInterval(() => {
  const now = Date.now();
  ['bot', 'online'].forEach(mode => {
    const ar = arenas[mode];
    ar.foods = ar.foods.filter(f => f.val === 1 || (now - (f.createdAt || now) < 8000));
    if (ar.foods.length > 90) ar.foods.splice(0, ar.foods.length - 90);
    while (ar.foods.length < 70) spawnFood(ar);

    const alive = Object.values(ar.snakes).filter(s => !s.dead);
    alive.forEach(s => {
      const head = s.body[0];
      if (!head) return;
      if (s.isBot) {
        if (Math.hypot(head.x, head.y) > MAP_R - 140) s.targetAngle = Math.atan2(-head.y, -head.x);
        else if (Math.random() < 0.06) s.targetAngle += (Math.random() - 0.5) * 1.6;
      }
      let diff = s.targetAngle - s.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      s.angle += Math.sign(diff) * Math.min(Math.abs(diff), 0.38);

      const canBoost = s.boost && s.score > 20;
      const spd = canBoost ? 7.2 : 4.2;
      if (canBoost && Math.random() < 0.25) {
        s.score = Math.max(18, s.score - 1);
        const tail = s.body[s.body.length - 1];
        spawnFood(ar, tail.x, tail.y, 1, s.color);
      }

      const nx = head.x + Math.cos(s.angle) * spd, ny = head.y + Math.sin(s.angle) * spd;
      if (Math.hypot(nx, ny) > MAP_R) { killSnake(ar, mode, s); return; }

      s.body.unshift({ x: nx, y: ny });
      const targetLen = Math.min(180, Math.floor(s.score));
      while (s.body.length > targetLen) s.body.pop();

      for (let i = ar.foods.length - 1; i >= 0; i--) {
        if (Math.hypot(nx - ar.foods[i].x, ny - ar.foods[i].y) < 22) {
          s.score += ar.foods[i].val;
          if (!s.isBot) updateBestLen(s.name, s.score);
          ar.foods.splice(i, 1);
        }
      }
    });

    for (const a of alive) {
      if (a.dead) continue;
      const h = a.body[0];
      for (const b of alive) {
        if (a.id === b.id || b.dead) continue;
        for (let i = 4; i < b.body.length; i += 2) {
          if (Math.hypot(h.x - b.body[i].x, h.y - b.body[i].y) < 16) {
            if (!b.isBot) addRank(b.name, a.isBot ? 15 : 35);
            killSnake(ar, mode, a);
            break;
          }
        }
        if (a.dead) break;
      }
    }

    const lb = Object.values(ar.snakes).filter(s => !s.dead).sort((a, b) => b.score - a.score).slice(0, 8).map(s => ({ name: s.name, score: Math.floor(s.score) }));
    const onlineHumans = Object.values(arenas.online.snakes).filter(s => !s.isBot && !s.dead).length;
    io.to(mode).emit('state', { snakes: ar.snakes, foods: ar.foods, lb, mapR: MAP_R, onlineCount: onlineHumans });
  });
}, 33);

io.on('connection', (socket) => {
  socket.emit('rank-update', Object.values(rankDB));

  socket.on('get-profile', (name) => {
    const clean = (name || 'Rắn Chúa').trim().slice(0, 14);
    if (!rankDB[clean]) { rankDB[clean] = { name: clean, rank: 0, bestLen: 18 }; saveRank(); }
    socket.emit('profile', rankDB[clean]);
  });

    socket.on('buy-skin', ({ name, skinId, price }) => {
    const u = getOrCreateUser(name);
    if (!u.ownedSkins) u.ownedSkins = [1];
    if (u.ownedSkins.includes(skinId)) {
      u.skin = skinId; saveRank(); socket.emit('profile', u); return;
    }
    if ((u.monthPoints || 0) >= price) {
      u.monthPoints -= price;
      u.ownedSkins.push(skinId);
      u.skin = skinId;
      saveRank();
      socket.emit('profile', u);
      io.emit('rank-update', db);
    }
  });

  socket.on('join', ({ name, mode }) => {
    const m = mode === 'online' ? 'online' : 'bot';
    if (socket.curMode) { delete arenas[socket.curMode].snakes[socket.id]; socket.leave(socket.curMode); }
    socket.curMode = m;
    socket.join(m);
    const clean = (name || 'Rắn Chúa').trim().slice(0, 14);
    if (!rankDB[clean]) { rankDB[clean] = { name: clean, rank: 0, bestLen: 18 }; saveRank(); }
    arenas[m].snakes[socket.id] = createSnake(socket.id, clean, false);
    io.emit('rank-update', Object.values(rankDB));
  });

  socket.on('steer', ({ angle, boost }) => {
    const ar = arenas[socket.curMode]; if (!ar) return;
    const s = ar.snakes[socket.id];
    if (s && !s.dead) { s.targetAngle = angle; s.boost = Boolean(boost); }
  });

  socket.on('respawn', (name) => {
    const ar = arenas[socket.curMode]; if (!ar) return;
    const clean = (name || 'Rắn Chúa').trim().slice(0, 14);
    ar.snakes[socket.id] = createSnake(socket.id, clean, false);
  });

  socket.on('disconnect', () => {
    if (socket.curMode && arenas[socket.curMode]) delete arenas[socket.curMode].snakes[socket.id];
  });
});

server.listen(process.env.PORT || 8888, () => console.log('SLITHER ARENA RANK & ONLINE DANG CHAY TAI http://localhost:8888'));





