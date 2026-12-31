import { DurableObject } from "cloudflare:workers";
import { isWallet, rpc, sha, words, blockHash, chainId, b64e, wallet, vaultOf, splitOf, curve, curveOf, collectIx, buyIx, feesTo, GLOBAL, holdIx, pack, giveIx, burnIx, noteIx, fundAccount, holders, onCurve, b58d, pace } from "./solana.js";
import { start, run, enter, portion } from "./vm.js";
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } }), no = (error, status = 400) => json({ error }, status);
const HOUR = 36e5, SOL = 1e9, COIN = 1e6;
const LEAST = 0.005 * SOL, KEEP = 0.005 * SOL; // the smallest fee worth collecting, and what the chain's wallet always keeps for Solana's costs
const TEAM = 10, CROWD = 400, HELD = 6e5; // people paid in one transaction, people paid in one payout, and how long you need to have held to be in it

// One of these for each coin. It has a program, written by the person who launched the coin, that decides what the trading fees do.
// Every reading of the price, every rule that runs and everything it did becomes a block, signed by the chain's own wallet.
export class Chain extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.sql = ctx.storage.sql; this.c = ctx.storage.kv.get("c") || null; this.f = ctx.storage.kv.get("f") || null; this.seen = 0; this.hits = new Map(); this.q = Promise.resolve(); }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  get hub() { return this.env.HUB.get(this.env.HUB.idFromName("main")); }
  lock(f) { const r = this.q.then(f); this.q = r.catch(() => {}); return r; }
  limit(k, max) { k += Math.floor(Date.now() / 6e4); const n = (this.hits.get(k) || 0) + 1; if (this.hits.size > 4000) this.hits.clear(); this.hits.set(k, n); return n > max; }
  ms(t) { return t / (Number(this.env.TEST_FAST) || 1); }
  // Only coins launched on this site get a chain, plus the site's own one, "verso".
  async open(key) {
    if (this.c) return this.c; const m = key === "verso" ? { name: "verso", sym: "VERSO" } : await this.hub.coin(key); if (!m) return null;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS blocks(h INTEGER PRIMARY KEY, t INTEGER, data TEXT); CREATE TABLE IF NOT EXISTS outs(id INTEGER PRIMARY KEY AUTOINCREMENT, live INTEGER, data TEXT);
      CREATE TABLE IF NOT EXISTS folk(w TEXT PRIMARY KEY, low INTEGER DEFAULT 0, person INTEGER, won INTEGER DEFAULT 0, skip INTEGER DEFAULT 0);`);
    this.c = { key, name: m.name, sym: m.sym, id: await chainId(key) }; this.ctx.storage.kv.put("c", this.c); return this.c;
  }
  get h() { return this.all("SELECT MAX(h) h FROM blocks")[0].h || 0; }
  async fetch(req) {
    const u = new URL(req.url), [, key, what = ""] = /^\/api\/chain\/([^/]+)(?:\/(\w+))?$/.exec(u.pathname), ip = req.headers.get("cf-connecting-ip") || "local", q = u.searchParams;
    try {
      if (this.limit("a" + ip, 90)) return no("Too many requests. Wait a minute.", 429);
      if (req.method !== "GET" || !(await this.open(key))) return no("There is no chain for that coin.", 404);
      if (what === "live") {
        if (req.headers.get("upgrade") !== "websocket") return no("Not found.", 404);
        if (this.ctx.getWebSockets().length > 2000) return no("Too many people right now.", 503);
        const p = new WebSocketPair(); this.ctx.acceptWebSocket(p[1]); return new Response(null, { status: 101, webSocket: p[0] });
      }
      if (what === "blocks") return json(this.all("SELECT data FROM blocks WHERE h>=? ORDER BY h LIMIT 200", Math.max(1, Number(q.get("from")) || 1)).map((r) => JSON.parse(r.data)));
      if (!what) { this.poke(); return json({ id: this.c.id, h: this.h, hour: this.ms(HOUR), fees: this.fees(), path: this.f ? this.f.s.reads.slice(-240) : [], blocks: this.all("SELECT data FROM blocks ORDER BY h DESC LIMIT 40").reverse().map((r) => JSON.parse(r.data)) }); }
      return no("Not found.", 404);
    } catch (e) { console.error(key, what, e?.stack || e); return no("Solana didn't answer. Try again in a moment.", 503); }
  }
  // Adds one block to the end and shows it to everyone. The block goes through the same rules the page checks it with, so a wrong one can't be written.
  record(o, also) {
    return this.lock(async () => {
      const key = await this.key(), last = this.all("SELECT h, t, data FROM blocks ORDER BY h DESC LIMIT 1")[0], v = JSON.stringify(o), S = o.t === "program" ? this.f.s : structuredClone(this.f.s), h = (last?.h || 0) + 1;
      if (o.t !== "program") { const bad = enter(S, o); if (bad) throw new Error(`A ${o.t} block broke the rules: ${bad}`); }
      const x = { w: key.address, k: o.t, v, n: h }; x.sig = b64e(await key.sign(new TextEncoder().encode(words(this.c, x))));
      const k = { h, t: Math.max(Date.now(), last?.t || 0), prev: last ? JSON.parse(last.data).hash : this.c.id, ...x, m: await sha(v) }; k.hash = await blockHash(k);
      this.ctx.storage.transactionSync(() => { this.sql.exec("INSERT INTO blocks(h,t,data) VALUES(?,?,?)", k.h, k.t, JSON.stringify(k)); this.f.s = S; also?.(k); this.put(); });
      this.tell({ block: k, fees: this.fees() }); this.ctx.waitUntil(this.hub.wrote(this.c.key, k.h)); return k;
    });
  }
  tell(x) { const s = JSON.stringify(x); for (const c of this.ctx.getWebSockets()) try { c.send(s); } catch {} }
  webSocketMessage() {} // people only listen here
  webSocketClose(ws) { try { ws.close(); } catch {} }

  // ---- the money. All of the coin's creator fees are locked to this wallet, and only the program can spend them.
  async key() { const k = await wallet(this.ctx.storage.kv.get("seed"), `fund:${this.c.key}`); if (this.f && k.address !== this.f.fund) throw new Error("This wallet's secret doesn't match"); return k; }
  put() { this.ctx.storage.kv.put("f", this.f); }
  fees() { const f = this.f; if (!f) return null; const { reads, hour, ...s } = f.s, top = reads.map((r) => r[1]); return { fund: f.fund, grad: !!f.grad, lock: f.lock || null, people: f.people || 0, now: f.now || 0, top: Math.max(f.now || 0, ...top), ...s, sol: f.have ?? s.sol }; }
  // Called once the fees are locked to this wallet on Solana. The program goes into the first block and can never change.
  async begin(mint, seed, src) {
    if (this.f?.s) return; if (String(seed || "").length < 32) throw new Error("No secret for this coin's wallet"); if (!(await this.open(mint))) throw new Error("Unknown coin");
    this.ctx.storage.kv.put("seed", seed); const k = await wallet(seed, `fund:${mint}`), at = Date.now(); this.f = { fund: k.address, vault: await vaultOf(await splitOf(mint)), s: start(src, at, this.ms(HOUR)), moved: at };
    await this.record({ t: "program", at, src }); await this.soon();
  }
  soon(ms = 1500) { return this.ctx.storage.setAlarm(Date.now() + ms); }
  poke() { if (this.f && Date.now() - this.seen > 2e4) { this.seen = Date.now(); this.ctx.waitUntil(this.ctx.storage.getAlarm().then((a) => (!a || a > Date.now() + 2e4 ? this.soon() : 0))); } }
  live() { return this.all("SELECT COUNT(*) n FROM outs WHERE live=1")[0].n; }
  out(o) { this.sql.exec("INSERT INTO outs(live,data) VALUES(1,?)", JSON.stringify({ ...o, tries: 0 })); }
  save(id, o, live = 1) { this.sql.exec("UPDATE outs SET live=?, data=? WHERE id=?", live, JSON.stringify(o), id); }
  async curve() { const d = (await rpc(this.env, "getAccountInfo", [await curveOf(this.c.key), { encoding: "base64", commitment: "confirmed" }])).value?.data?.[0]; return d ? curve(d) : { done: true }; }

  // Reads the price and the saved fees, and hands them to the program. One thing at a time, so no balance is ever counted twice.
  async look() {
    const f = this.f, S = f.s, now = Date.now(), got = (await rpc(this.env, "getMultipleAccounts", [[f.fund, f.vault, await curveOf(this.c.key)], { encoding: "base64", dataSlice: { offset: 0, length: 133 }, commitment: "confirmed" }])).value, v = got.map((x) => x?.lamports || 0);
    const cv = got[2]?.data?.[0] ? curve(got[2].data[0]) : { done: true, unswept: 0 }, wait = Math.max(0, v[1] - 890880) + cv.unswept, have = Math.max(0, v[0] - KEEP), last = S.reads.at(-1), price = cv.done ? last?.[1] || 0 : cv.sol / cv.tok;
    if (f.now !== price || f.have !== have || !!f.grad !== cv.done) { if (f.now !== price) f.moved = now; f.now = price; f.have = have; f.grad = cv.done; this.put(); this.tell({ fees: this.fees() }); }
    if (v[0] > 1.2e6) { const h = this.h; if (h > (f.lockAt || 0) && now - (f.lockT || 0) > this.ms(HOUR)) { f.lockT = now; this.put(); return this.out({ lock: h, hash: JSON.parse(this.all("SELECT data FROM blocks WHERE h=?", h)[0].data).hash }); } }
    // collecting fees and running the program take turns, so a busy coin that always has new fees still gets to its rules
    if (!cv.done && wait >= LEAST && v[0] > 1e6 && !f.got && now > (f.pause || 0)) { f.got = 1; this.put(); return this.out({ collect: 1 }); } if (f.got) { f.got = 0; this.put(); } // only saved when it changed: Cloudflare counts every write
    if (!price) return; const r = { at: now, price, sol: cv.done ? 0 : have }, ran = run(structuredClone(S), r); // off pump.fun's first curve we can't buy, but rules can still use the coins that are saved
    if (ran.length || !last || (now - last[0] > this.ms(3e5) && (price > S.high * 1.02 || Math.abs(price / last[1] - 1) >= 0.05))) await this.record({ t: "read", ...r, ran });
  }
  // Carries out what a rule decided. First the buy, if it spends SOL, and then the burn or the payout.
  async work() {
    const f = this.f, j = f.s.jobs[0]; if (j.sol && !j.done) return this.out({ buy: 1, sol: j.sol, i: j.i });
    if (j.act === "burn") return this.out({ burn: j.coins, i: j.i }); return this.payout(j);
  }
  skip(i, why) { return this.record({ t: "skip", i, why }); }
  // Everybody holding the coin in their own wallet, read straight from Solana. You count for the fewest coins you had over the last ten minutes, so buying just before a payout gets nothing.
  async crowd() {
    const f = this.f, list = await holders(this.env, this.c.key), known = new Map(this.all("SELECT * FROM folk").map((r) => [r.w, r])), out = [];
    for (const x of list) { if (out.length >= CROWD * 1.5) break; if (x.w === f.fund || x.n < COIN) continue; const k = known.get(x.w); if (!(k?.person ?? onCurve(b58d(x.w)))) { if (!k) this.sql.exec("INSERT INTO folk(w,person) VALUES(?,0)", x.w); continue; } out.push({ ...x, low: Math.min(k?.low || 0, x.n), skip: k?.skip || 0 }); } // pump.fun's own account isn't a person
    this.ctx.storage.transactionSync(() => { const here = new Set(out.map((x) => x.w)); for (const [w, k] of known) if (k.low > 0 && !here.has(w)) this.sql.exec("UPDATE folk SET low=0 WHERE w=?", w); for (const x of out) if (known.get(x.w)?.low !== x.n || !known.get(x.w).person) this.sql.exec("INSERT INTO folk(w,low,person) VALUES(?,?,1) ON CONFLICT(w) DO UPDATE SET low=excluded.low", x.w, x.n); f.snap = Date.now(); f.people = out.length; this.put(); }); return out;
  }
  async payout(j) {
    const f = this.f, now = Date.now(), u = f.pay;
    if (u) { // every payment has landed or been given up on
      if (!u.by.length) { f.pay = null; return this.skip(j.i, "nobody could be paid"); }
      return this.record({ t: "pay", i: j.i, coins: u.by.reduce((a, x) => a + x[1], 0), sum: u.sum, by: u.by, tx: u.tx }, () => { f.pay = null; for (const [w, n] of u.by) this.sql.exec("UPDATE folk SET won=won+? WHERE w=?", n, w); });
    }
    try { if (!f.snap || now - f.snap > this.ms(9 * HELD)) return void (await this.crowd()); if (now - f.snap < this.ms(HELD)) return; var L = (await this.crowd()).filter((x) => x.low >= COIN && x.skip < now).slice(0, CROWD); f.miss = 0; }
    catch (e) { f.miss = (f.miss || 0) + 1; this.put(); if (f.miss < 5) throw e; f.miss = 0; return this.skip(j.i, "the list of holders couldn't be read"); }
    const sum = L.reduce((a, x) => a + x.low, 0), pay = L.map((x) => [x.w, x.acct, sum ? portion(j.coins, x.low, sum) : 0, x.low]).filter((x) => x[2] >= COIN); if (!pay.length) return this.skip(j.i, "nobody has held for ten minutes yet");
    this.ctx.storage.transactionSync(() => { f.pay = { sum, by: [], tx: [] }; for (let i = 0; i < pay.length; i += TEAM) this.out({ pay: pay.slice(i, i + TEAM) }); this.put(); });
  }
  async alarm() {
    const f = this.f; if (!f?.s) return;
    try { if (!this.live()) { if (f.s.jobs.length) await this.work(); else await this.look(); } } catch (e) { console.error("look", this.c.key, e.message); }
    const r = this.all("SELECT id, data FROM outs WHERE live=1 ORDER BY id LIMIT 1")[0]; if (r) try { await this.step(r.id, JSON.parse(r.data)); } catch (e) { console.error("step", this.c.key, e.message); }
    const rest = pace(f, Date.now()), busy = this.live() || f.s.jobs.length, waiting = !this.live() && f.s.jobs[0]?.act === "pay" && f.snap ? Math.max(3000, f.snap + this.ms(HELD) - Date.now()) : 3000;
    await this.soon(busy ? Math.min(waiting, this.ms(HELD) + 3000) : this.again || f.got ? 3000 : Number(this.env.TEST_FAST) ? 3000 : rest); this.again = false;
  }

  // Saved before it's sent, and only signed again once the first one can no longer land. That way nothing is ever paid twice.
  async step(id, o) {
    const f = this.f, mint = this.c.key;
    if (!o.tx) {
      if (o.lock && o.tries > 1) return this.save(id, o, 0);
      if (o.collect && o.tries > 3) { f.pause = Date.now() + HOUR; this.put(); return this.save(id, o, 0); } // each try costs a fee, so wait an hour
      if ((o.buy || o.burn) && o.tries > 3) return void (await this.record({ t: "skip", i: o.i, why: o.buy ? "pump.fun refused the buy" : "Solana refused the burn" }, () => this.save(id, o, 0)));
      if (o.pay && o.tries > 1) return this.ctx.storage.transactionSync(() => { // somebody in here can't be paid. Split the group until we know who, and leave them out for a week.
        if (o.pay.length === 1) this.sql.exec("UPDATE folk SET skip=? WHERE w=?", Date.now() + 7 * 864e5, o.pay[0][0]); else { const m = o.pay.length >> 1; this.out({ pay: o.pay.slice(0, m) }); this.out({ pay: o.pay.slice(m) }); } this.save(id, o, 0); });
      const key = await this.key(), h = (await rpc(this.env, "getLatestBlockhash", [{ commitment: "confirmed" }])).value, from = await fundAccount(f.fund, mint); let x;
      if (o.pay) x = await pack([key], o.pay.map(([, a, n]) => giveIx(from, f.fund, mint, a, n)), h.blockhash, 30000 + 15000 * o.pay.length, 40000);
      else if (o.burn) x = await pack([key], [burnIx(from, f.fund, mint, o.burn)], h.blockhash, 60000, 40000);
      else if (o.lock) x = await pack([key], [noteIx(f.fund, `verso ${o.lock} ${o.hash}`)], h.blockhash, 60000, 25000);
      else { const cv = await this.curve(); if (cv.done) { if (o.buy) return void (await this.record({ t: "skip", i: o.i, why: "the coin graduated" }, () => this.save(id, o, 0))); return this.save(id, o, 0); }
        if (o.collect) x = await pack([key], await collectIx(f.fund, mint, cv.unswept, f.fund), h.blockhash, 200000, 25000);
        else { // the price can move 2% at most
          const net = Math.floor(o.sol * 0.985), n = Math.min(cv.left || 0, Math.floor(Number((BigInt(cv.tok) * BigInt(net)) / BigInt(cv.sol + net)) * 0.98)); if (n < COIN) { o.tries = 9; return this.save(id, o); }
          x = await pack([key], [await holdIx(f.fund, f.fund, mint), await buyIx(f.fund, mint, n, o.sol, feesTo((await rpc(this.env, "getAccountInfo", [GLOBAL, { encoding: "base64", commitment: "confirmed" }])).value.data[0], cv.may))], h.blockhash, 250000, 40000);
        } }
      o.tx = { ...x, until: h.lastValidBlockHeight }; this.save(id, o); await this.ctx.storage.sync(); return this.push(o);
    }
    const see = async () => (await rpc(this.env, "getSignatureStatuses", [[o.tx.sig], { searchTransactionHistory: true }])).value[0]; let s = await see();
    if (!s) { if ((await rpc(this.env, "getBlockHeight", [{ commitment: "finalized" }])) <= o.tx.until + 150) return this.push(o); s = await see(); if (!s) { o.tx = null; if (!o.pay) o.tries++; return this.save(id, o); } }
    if (s.confirmationStatus !== "finalized") return; if (s.err) { o.tx = null; o.tries++; return this.save(id, o); }
    this.again = true; const sig = o.tx.sig, done = { ...o, tx: null, sig }, end = () => this.save(id, done, 0);
    if (o.collect) return end();
    if (o.lock) return void (await this.record({ t: "lock", h: o.lock, hash: o.hash, tx: [sig] }, (k) => { f.lock = { h: o.lock, t: Date.now(), tx: sig }; f.lockAt = k.h; end(); }));
    if (o.burn) return void (await this.record({ t: "burn", i: o.i, coins: o.burn, tx: [sig] }, end));
    if (o.pay) return this.ctx.storage.transactionSync(() => { for (const [w, , n, low] of o.pay) f.pay.by.push([w, n, low]); f.pay.tx.push(sig); this.put(); end(); });
    const t = await rpc(this.env, "getTransaction", [sig, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }]); if (!t?.meta) return;
    let n = 0; for (const [l, g] of [[t.meta.postTokenBalances, 1], [t.meta.preTokenBalances, -1]]) for (const x of l || []) if (x.mint === mint && x.owner === f.fund) n += g * Number(x.uiTokenAmount.amount);
    if (!(n > 0)) throw new Error("A buy brought no coins"); await this.record({ t: "buy", i: o.i, coins: n, sol: o.sol, tx: [sig] }, end);
  }
  push(o) { return rpc(this.env, "sendTransaction", [o.tx.raw, { encoding: "base64", skipPreflight: true, maxRetries: 3 }]).catch((e) => console.error("send", e.message)); }
}
