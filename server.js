const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/manifest.json', (req, res) => res.sendFile(path.join(__dirname, 'manifest.json')));
app.get('/sw.js', (req, res) => res.sendFile(path.join(__dirname, 'sw.js')));
app.get('/icon.png', (req, res) => res.sendFile(path.join(__dirname, 'icon.png')));

const MAP_R = 1200;
const COLORS = ['#00f5d4', '#ff0055', '#ffd700', '#ff9f1c', '#a855f7', '#00b4d8', '#2ecc71'];
const snakes = {};
let foods = [], foodId = 1;

function spawnFood(x, y, val = 1, col = null) {
  foods.push({
    id: foodId++,
    x: x ?? (Math.random() - 0.5) * MAP_R * 1.7,
    y: y ?? (Math.random() - 0.5) * MAP_R * 1.7,
    val,
    color: col || COLORS[Math.floor(Math.random() * COLORS.length)]
  });
}
for (let i = 0; i < 220; i++) spawnFood();

function createSnake(id, name, isBot = false) {
  const sx = (Math.random() - 0.5) * MAP_R * 1.2, sy = (Math.random() - 0.5) * MAP_R * 1.2;
  const body = [];
  for (let i = 0; i < 18; i++) body.push({ x: sx - i * 6, y: sy });
  return {
    id, name, isBot, body, angle: Math.random() * Math.PI * 2, targetAngle: 0,
    score: 18, boost: false, dead: false,
    color: COLORS[Math.floor(Math.random() * COLORS.length)]
  };
}

for (let i = 1; i <= 15; i++) snakes['bot_' + i] = createSnake('bot_' + i, 'Rắn Bot #' + i, true);

function killSnake(s) {
  if (s.dead) return;
  s.dead = true;
  for (let i = 0; i < s.body.length; i += 2) {
    spawnFood(s.body[i].x + (Math.random() - 0.5) * 15, s.body[i].y + (Math.random() - 0.5) * 15, 3, s.color);
  }
  if (s.isBot) setTimeout(() => { snakes[s.id] = createSnake(s.id, s.name, true); }, 2500);
}

setInterval(() => {
  while (foods.length < 220) spawnFood();
  const alive = Object.values(snakes).filter(s => !s.dead);

  alive.forEach(s => {
    const head = s.body[0];
    if (s.isBot) {
      if (Math.hypot(head.x, head.y) > MAP_R - 140) s.targetAngle = Math.atan2(-head.y, -head.x);
      else if (Math.random() < 0.06) s.targetAngle += (Math.random() - 0.5) * 1.6;
    }
    let diff = s.targetAngle - s.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    s.angle += Math.sign(diff) * Math.min(Math.abs(diff), 0.14);

    const canBoost = s.boost && s.score > 20;
    const spd = canBoost ? 7.2 : 4.2;
    if (canBoost && Math.random() < 0.25) {
      s.score = Math.max(18, s.score - 1);
      const tail = s.body[s.body.length - 1];
      spawnFood(tail.x, tail.y, 1, s.color);
    }

    const nx = head.x + Math.cos(s.angle) * spd, ny = head.y + Math.sin(s.angle) * spd;
    if (Math.hypot(nx, ny) > MAP_R) { killSnake(s); return; }

    s.body.unshift({ x: nx, y: ny });
    const targetLen = Math.min(180, Math.floor(s.score));
    while (s.body.length > targetLen) s.body.pop();

    // Ăn hạt năng lượng
    for (let i = foods.length - 1; i >= 0; i--) {
      if (Math.hypot(nx - foods[i].x, ny - foods[i].y) < 22) {
        s.score += foods[i].val;
        foods.splice(i, 1);
      }
    }
  });

  // Kiểm tra đầu rắn đâm vào thân rắn khác
  for (const a of alive) {
    if (a.dead) continue;
    const h = a.body[0];
    for (const b of alive) {
      if (a.id === b.id || b.dead) continue;
      for (let i = 4; i < b.body.length; i += 2) {
        if (Math.hypot(h.x - b.body[i].x, h.y - b.body[i].y) < 16) {
          b.score += Math.floor(a.score * 0.2);
          killSnake(a);
          break;
        }
      }
      if (a.dead) break;
    }
  }

  const lb = Object.values(snakes).filter(s => !s.dead).sort((a, b) => b.score - a.score).slice(0, 8).map(s => ({ name: s.name, score: Math.floor(s.score) }));
  io.emit('state', { snakes, foods, lb, mapR: MAP_R });
}, 33);

io.on('connection', (socket) => {
  socket.on('join', (name) => { snakes[socket.id] = createSnake(socket.id, (name || 'Rắn Chúa').slice(0, 14), false); });
  socket.on('steer', ({ angle, boost }) => { const s = snakes[socket.id]; if (s && !s.dead) { s.targetAngle = angle; s.boost = Boolean(boost); } });
  socket.on('respawn', (name) => { snakes[socket.id] = createSnake(socket.id, (name || 'Rắn Chúa').slice(0, 14), false); });
  socket.on('disconnect', () => delete snakes[socket.id]);
});

server.listen(process.env.PORT || 3004, () => console.log('SNAKE BATTLE ARENA DANG CHAY TAI http://localhost:3004'));


