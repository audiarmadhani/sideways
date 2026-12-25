// node server/check.mjs [url]   Plays through the life of a room against a running race server and fails on anything unexpected.
// The address ends in /api/, for example http://localhost:8917/api/ (npm run server) or the one on the website.
const base = process.argv[2] ?? "http://localhost:8917/api/";
const look = { car: "pocket", colour: "#e8492e", setup: { engine: "stock" } };
// How long a connection may be silent, as in src/net/protocol.ts.
const VISIBLE_SILENT = 60_000;
let failures = 0;
const check = (what, ok, more = "") => { if (!ok) failures++; console.log(ok ? "ok  " : "FAIL", what, ok ? "" : more); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  log = []; closed = null; room = null; id = null;
  constructor(code, name, { version = "test", token = crypto.randomUUID(), hello = true } = {}) {
    this.token = token;
    this.socket = new WebSocket(new URL(`rooms/${code}`, base).href.replace(/^http/, "ws"));
    this.socket.onopen = () => { if (hello) this.send({ kind: "hello", version, token, name, look, visible: true }); };
    this.socket.onclose = (e) => { this.closed = e.code; };
    this.socket.onmessage = ({ data }) => { if (data === "yes") return; const m = JSON.parse(data); this.log.push(m); if (m.kind === "room") this.room = m.room; if (m.kind === "welcome") this.id = m.id; };
  }
  send(m) { this.socket.send(JSON.stringify(m)); }
  async until(what, test, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { const v = test(this); if (v) return v; await wait(15); } failures++; console.log("FAIL waited too long for", what); return null; }
  got(kind) { return this.log.filter((m) => m.kind === kind); }
}
const make = async () => (await (await fetch(new URL("rooms", base), { method: "POST" })).json()).code;
const car = (slot, distance = 0) => [slot, 1, 2, 3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, distance];
const settings = { track: "docks", laps: 1, rivals: 2, difficulty: "easy", weather: "clear", time: "day", damage: true, open: true };

// Runs next to everything else, because it takes a minute: the host's connection dies without a word.
const quietCode = await make();
const dead = new Client(quietCode, "Dead"); await dead.until("the quiet room", (c) => c.room);
const alive = new Client(quietCode, "Alive"); await alive.until("company", (c) => c.room?.players.length === 2);
const born = Date.now(); const alive25 = setInterval(() => alive.socket.send("still here"), 25_000);

const code = await make();
check("a room gets a code", /^[A-Z2-9]{4}$/.test(code), code);
const a = new Client(code, "Ann");
await a.until("the first welcome", (c) => c.room);
const b = new Client(code, "ann"), c = new Client(code, "sh1thead");
await a.until("three players", (x) => x.room.players.length === 3);
const names = a.room.players.map((p) => p.name);
check("names are unique and clean", names[0] === "Ann" && new Set(names.map((n) => n.toLowerCase())).size === 3 && names.some((n) => n.startsWith("Driver")), names.join(", "));
const thai = new Client(code, "น้ำฝน"); await thai.until("a name", (x) => x.room); check("names in other writing stay whole", thai.room.players.at(-1).name === "น้ำฝน", thai.room.players.at(-1).name); thai.socket.close(); await a.until("three again", (x) => x.room.players.length === 3);
check("the first one in is the host", a.room.host === a.id);

const stranger = new Client("ZZZZ", "X"); await stranger.until("a missing room", (x) => x.closed); check("a room that doesn't exist says so", stranger.closed === 4001, stranger.closed);
const old = new Client(code, "Old", { version: "older" }); await old.until("a refusal", (x) => x.closed); check("another version is turned away", old.closed === 4003, old.closed);

b.send({ kind: "settings", settings }); await wait(200); check("only the host changes the race", a.room.settings.track !== "docks");
a.send({ kind: "settings", settings }); await b.until("new settings", (x) => x.room.settings.track === "docks");
await wait(400);
const listed = await (await fetch(new URL("rooms", base))).json();
check("an open room is on the list", listed.some((r) => r.code === code && r.players === 3), JSON.stringify(listed));

a.send({ kind: "ping", sent: 5 }); const pong = await a.until("a pong", (x) => x.got("pong")[0]); check("the clock answers", pong?.sent === 5 && Math.abs(pong.now - Date.now()) < 5000, JSON.stringify(pong));

a.send({ kind: "start", drivers: [3, 7, 9] });
const all = [a, b, c], grids = await Promise.all(all.map((x) => x.until("the grid", (y) => y.got("grid")[0]?.grid)));
check("everyone gets the same grid", grids.every((g) => JSON.stringify(g) === JSON.stringify(grids[0])));
const grid = grids[0], slotOf = (x) => grid.seats.find((s) => s.id === x.id).slot;
check("two AI cars in front of three people", grid.seats.length === 5 && grid.seats[0].kind === "ai" && grid.seats[1].driver === 7 && grid.seats[2].kind === "person");
check("the host keeps the AI", grid.keeper === a.id);
const late = new Client(code, "Late"); await late.until("the lobby", (x) => x.room);
for (const x of all) { check("nobody goes before all are ready", x.got("go").length === 0); x.send({ kind: "loaded", race: 1 }); await wait(60); }
const go = await c.until("the start", (x) => x.got("go")[0]); check("the start is a few seconds away", go.at - Date.now() > 2500 && go.at - Date.now() < 5000, go.at - Date.now());

const move = (x, slots, time = 0.1) => x.send({ kind: "move", race: 1, time, cars: slots.map((s) => car(s)) });
move(a, [slotOf(a), 0, 1]); await b.until("the host's cars", (x) => x.got("move").length === 1);
check("cars arrive as they were sent", JSON.stringify(b.got("move")[0].cars[1]) === JSON.stringify(car(0)));
move(b, [slotOf(b), 0]); move(b, [slotOf(a)]); b.send({ kind: "move", race: 1, time: 0, cars: [[1, 2, 3]] }); move(b, [slotOf(b)], 0.2);
await c.until("a move", (x) => x.got("move").length >= 2); await wait(200);
check("nobody can move someone else's car", c.got("move").length === 2 && c.got("move")[1].time === 0.2, JSON.stringify(c.got("move").map((m) => m.cars.map((r) => r[0]))));
check("those in the lobby aren't bothered", late.got("move").length === 0 && late.got("grid").length === 0 && late.room.phase === "racing");
b.send({ kind: "finish", race: 1, slot: slotOf(b), total: 5.5, best: 5.5 }); await wait(200); check("nobody is home before the time it takes", a.got("finish").length === 0);

a.send({ kind: "visible", on: false });
const kept = await b.until("a new keeper", (x) => x.got("keeper").at(-1)); check("someone who is looking takes over the AI", [b.id, c.id].includes(kept.id) && c.got("away")[0]?.on === true, JSON.stringify(kept));
const [keeper, other] = kept.id === b.id ? [b, c] : [c, b];
move(keeper, [slotOf(keeper), 0], 0.3); await other.until("the AI from its new keeper", (x) => x.got("move").at(-1).time === 0.3);

keeper.send({ kind: "lap", race: 1, slot: 0, best: 31.5 }); other.send({ kind: "lap", race: 1, slot: 1, best: 9 });
// Two connections have no order between them: without this the seat below may change hands before the lap arrives, and then the lap counts.
await wait(400);
b.socket.close(); await c.until("someone leaving", (x) => x.got("gone")[0]); await c.until("the AI moving on again", (x) => x.got("keeper").at(-1).id === c.id); check("the seat is gone", c.got("gone")[0].slot === slotOf(b));
const until = go.at + 6300; const beat = setInterval(() => { c.send({ kind: "move", race: 1, time: (Date.now() - go.at) / 1000, cars: [car(slotOf(c), 90), car(0, 80), car(1, 70)] }); }, 50); await wait(Math.max(0, until - Date.now())); clearInterval(beat);
const now = (Date.now() - go.at) / 1000;
c.send({ kind: "finish", race: 1, slot: slotOf(c), total: now, best: now }); await a.until("a finish", (x) => x.got("finish")[0]); check("the finish arrives", Math.abs(a.got("finish")[0].total - now) < 0.001);
const last = await a.until("the last call", (x) => x.got("last")[0]); await c.until("the last call", (x) => x.got("last")[0]); check("the others hear how long they have", Math.abs(last.at - Date.now() - 60_000) < 1500 && c.got("last")[0]?.at === last.at, last.at - Date.now());
a.send({ kind: "quit", race: 0 }); await wait(200); check("leaving an earlier race doesn't count for this one", c.got("over").length === 0);
a.send({ kind: "quit", race: 1 }); await c.until("the end", (x) => x.got("over")[0]); await c.until("the lobby", (x) => x.room.phase === "lobby"); check("the race ends when nobody is left driving", c.room.players.length === 3);
const { rows, time } = c.got("over")[0], row = (slot) => JSON.stringify(rows.find((r) => r.slot === slot));
check("the end says how far everyone got", rows.length === 5 && time > now && row(0) === JSON.stringify({ slot: 0, distance: 80, best: 31.5, total: null }) && row(1) === JSON.stringify({ slot: 1, distance: 70, best: null, total: null }) && rows.find((r) => r.slot === slotOf(c)).total === now, JSON.stringify(rows));

a.socket.close(); await c.until("a new host", (x) => x.room.host === c.id); check("the next one in line becomes the host", true);
c.send({ kind: "kick", id: late.id }); await late.until("being removed", (x) => x.closed); check("the host can remove someone", late.closed === 4004, late.closed);
const again = new Client(code, "Late", { token: late.token }); await again.until("a refusal", (x) => x.closed); check("and they stay out", again.closed === 4004, again.closed);
const same = new Client(code, "Cee", { token: c.token }); await same.until("the lobby", (x) => x.room); await c.until("being replaced", (x) => x.closed); check("the same window joining again takes its place", c.closed === 4005 && same.room.players.length === 1 && same.room.host === same.id, `${c.closed} ${JSON.stringify(same.room)}`);

const guest = new Client(code, "Guest"); await guest.until("a guest", (x) => x.room);
const back = new Client(code, "Cee", { token: same.token }); await guest.until("the host coming back", (x) => x.room.players.some((p) => p.id === back.id)); check("a host who joins again is still the host", guest.room.host === back.id && guest.room.players.length === 2, JSON.stringify(guest.room));
guest.socket.close(); await back.until("being alone", (x) => x.room.players.length === 1);

const many = []; for (let i = 0; i < 8; i++) { const x = new Client(code, `N${i}`); many.push(x); await x.until("an answer", (y) => y.room || y.closed); }
check("the ninth is one too many", many.filter((x) => x.closed === 4002).length === 1, many.map((x) => x.closed).join());
const flood = many[0]; for (let i = 0; i < 300; i++) flood.send({ kind: "ping", sent: i }); await flood.until("the last answer", (x) => x.got("pong").at(-1)?.sent === 299); check("a connection that hung for a while is forgiven", flood.closed === null, flood.closed);
for (let i = 0; i < 3500; i++) flood.send({ kind: "ping", sent: i }); await flood.until("being cut off", (x) => x.closed); check("a flood is cut off", flood.closed === 4006, flood.closed);
for (const x of [...many, back]) x.socket.close();
const onList = async () => (await (await fetch(new URL("rooms", base))).json()).some((r) => r.code === code);
let still = true; for (const end = Date.now() + 10_000; still && Date.now() < end; ) { await wait(300); still = await onList(); }
check("an empty room is off the list", !still);
check("other websites are refused", (await fetch(new URL("rooms", base), { headers: { Origin: "https://example.com" } })).status === 403);
await alive.until("the dead host to go", (x) => x.room.players.length === 1, born + VISIBLE_SILENT + 10_000 - Date.now()); clearInterval(alive25);
check("a dead connection is dropped after a minute", alive.room.host === alive.id && alive.closed === null && Date.now() - born > VISIBLE_SILENT - 1000, `${Date.now() - born} ms`);
await dead.until("the reason", (x) => x.closed); check("and told so, should it still listen", dead.closed === 4007, dead.closed); alive.socket.close();
console.log(failures ? `${failures} failed` : "all good"); process.exit(failures ? 1 : 0);
