const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, "public", "index.html");
const games = new Map();
const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const server = http.createServer((req, res) => {
  if (req.url.split("?")[0] === "/" || req.url.startsWith("/?")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    fs.createReadStream(INDEX).pipe(res);
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});
const wss = new WebSocketServer({ server, maxPayload: 100 * 1024 });

const rid = (n) => crypto.randomBytes(n).toString("hex");
function newCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => CHARS[crypto.randomInt(CHARS.length)]).join(""); } while (games.has(c));
  return c;
}
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const str = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

function cleanQuestions(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const x of raw.slice(0, 100)) {
    const q = str(x && x.q, 300);
    const o = Array.isArray(x && x.o) ? x.o.slice(0, 4).map((s) => str(s, 120)) : [];
    const c = Number(x && x.c);
    if (!q || o.length < 2 || o.some((s) => !s) || !Number.isInteger(c) || c < 0 || c >= o.length) return null;
    out.push({ q, o, c });
  }
  return out.length ? out : null;
}

function nextQuestion(g, p) {
  const idx = p.order[p.pos % p.order.length];
  const q = g.questions[idx];
  return { q: q.q, o: q.o, n: p.answered + 1 };
}
function board(g) {
  return [...g.players.values()]
    .map((p) => ({ name: p.name, score: p.score, answered: p.answered }))
    .sort((a, b) => b.score - a.score || a.answered - b.answered);
}
function broadcast(g) {
  const list = board(g);
  const base = { t: "board", status: g.status, target: g.target, points: g.points, total: g.questions.length, players: list, winner: g.winner };
  g.hosts.forEach((ws) => send(ws, base));
  g.players.forEach((p) => send(p.ws, { ...base, you: p.name }));
}

wss.on("connection", (ws) => {
  ws.game = null; ws.role = null; ws.pid = null;
  ws.on("message", (buf) => {
    let m;
    try { m = JSON.parse(buf.toString()); } catch { return; }
    if (!m || typeof m.t !== "string") return;

    if (m.t === "create") {
      const questions = cleanQuestions(m.questions);
      const points = Math.min(1000, Math.max(1, parseInt(m.points, 10) || 10));
      const target = Math.min(100000, Math.max(points, parseInt(m.target, 10) || 100));
      if (!questions) return send(ws, { t: "error", msg: "Check your questions: each needs text, 2 to 4 options and a correct answer." });
      const code = newCode(), key = rid(16);
      const g = { code, key, questions, points, target, status: "lobby", players: new Map(), hosts: new Set([ws]), winner: null, created: Date.now() };
      games.set(code, g);
      ws.game = g; ws.role = "host";
      send(ws, { t: "created", code, key });
      broadcast(g);
      return;
    }

    if (m.t === "host") {
      const g = games.get(str(m.code, 8).toUpperCase());
      if (!g || g.key !== m.key) return send(ws, { t: "gone" });
      g.hosts.add(ws); ws.game = g; ws.role = "host";
      send(ws, { t: "created", code: g.code, key: g.key });
      broadcast(g);
      return;
    }

    if (m.t === "join") {
      const g = games.get(str(m.code, 8).toUpperCase());
      if (!g) return send(ws, { t: "error", msg: "Game not found. Check the code." });
      let p = m.id && g.players.get(m.id);
      if (!p) {
        let name = str(m.name, 20);
        if (!name) return send(ws, { t: "error", msg: "Type your name to join." });
        if (g.players.size >= 150) return send(ws, { t: "error", msg: "This game is full." });
        const taken = new Set([...g.players.values()].map((x) => x.name.toLowerCase()));
        let base = name, k = 2;
        while (taken.has(name.toLowerCase())) name = base + " (" + k++ + ")";
        p = { id: rid(8), name, score: 0, answered: 0, pos: 0, order: shuffle([...g.questions.keys()]), ws: null };
        g.players.set(p.id, p);
      }
      p.ws = ws; ws.game = g; ws.role = "player"; ws.pid = p.id;
      send(ws, { t: "joined", id: p.id, name: p.name, score: p.score, q: g.status === "running" ? nextQuestion(g, p) : null });
      broadcast(g);
      return;
    }

    const g = ws.game;
    if (!g) return;

    if (ws.role === "host") {
      if (m.t === "start" && g.status === "lobby") {
        g.status = "running";
        g.players.forEach((p) => send(p.ws, { t: "start", q: nextQuestion(g, p) }));
        broadcast(g);
      } else if (m.t === "end" && g.status === "running") {
        g.status = "ended";
        broadcast(g);
      } else if (m.t === "again") {
        g.status = "lobby"; g.winner = null;
        g.players.forEach((p) => { p.score = 0; p.answered = 0; p.pos = 0; p.order = shuffle([...g.questions.keys()]); send(p.ws, { t: "reset" }); });
        broadcast(g);
      }
      return;
    }

    if (ws.role === "player" && m.t === "answer") {
      const p = g.players.get(ws.pid);
      if (!p || g.status !== "running") return;
      const q = g.questions[p.order[p.pos % p.order.length]];
      const ok = Number(m.i) === q.c;
      if (ok) p.score += g.points;
      p.answered++; p.pos++;
      let finished = false;
      if (p.score >= g.target && !g.winner) { g.winner = p.name; g.status = "ended"; finished = true; }
      send(ws, { t: "result", ok, correct: q.c, score: p.score, q: g.status === "running" ? nextQuestion(g, p) : null });
      broadcast(g);
    }
  });
  ws.on("close", () => {
    const g = ws.game;
    if (!g) return;
    g.hosts.delete(ws);
    if (ws.pid) { const p = g.players.get(ws.pid); if (p && p.ws === ws) p.ws = null; }
  });
});

setInterval(() => {
  const cutoff = Date.now() - 8 * 3600 * 1000;
  for (const [c, g] of games) if (g.created < cutoff) games.delete(c);
}, 600000);

server.listen(PORT, () => console.log("Student Race running on port " + PORT));
