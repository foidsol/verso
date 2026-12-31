import { DurableObject } from "cloudflare:workers";
import { b58d, b58e, b64d, isWallet as isKey, rpc, same, sha, splitOf, wallet } from "./solana.js";
import { compile } from "./vm.js";
export { Chain } from "./chain.js";
const COLOURS = ["cobalt", "moss", "tangerine", "plum", "rose", "smoke"];
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", GLOBAL = "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf", FEES = "8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt";
const json = (d, status = 200, h = {}) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...h } }), OPEN = { "access-control-allow-origin": "*" };
const sigOf = (raw) => b58e(b64d(raw).slice(1, 65));
const text = (x, n) => String(x ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, n), link = (x) => { try { const u = new URL(x); return u.protocol === "https:" && String(u).length < 200 ? String(u) : ""; } catch { return ""; } };

// Cloudflare keeps a copy of answers that are the same for everybody, so a crowd of visitors doesn't all land on one object.
// "secs" is how long a copy may be used. Without it, the answer's own cache rule decides: pictures and coin details never change.
async function shared(u, ctx, secs, ask) {
  const box = globalThis.caches?.default, key = u.origin + u.pathname, out = (r) => { if (!secs) return r; const h = new Headers(r.headers); h.set("cache-control", "no-store"); return new Response(r.body, { status: r.status, headers: h }); };
  if (!box) return ask(); const hit = u.searchParams.has("new") ? null : await box.match(key).catch(() => null); if (hit) return out(hit);
  const r = await ask(); if (r.status !== 200) return r;
  const h = new Headers(r.headers); if (secs) h.set("cache-control", `public, max-age=${secs}`);
  const [a, b] = r.body.tee(); ctx?.waitUntil?.(box.put(key, new Response(b, { headers: h })).catch(() => {})); return out(new Response(a, { headers: h }));
}
// One home connection can have millions of IPv6 addresses, so those count as one visitor by their first half.
const ipOf = (req) => { const ip = req.headers.get("cf-connecting-ip") || "local"; if (!ip.includes(":")) return ip; const [a, b] = ip.split("::"), l = a ? a.split(":") : [], r = b ? b.split(":") : []; return [...l, ...(ip.includes("::") ? Array(Math.max(0, 8 - l.length - r.length)).fill("0") : []), ...r].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":"); };

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    if (!/^\/(api|m|i)\//.test(u.pathname)) return env.ASSETS.fetch(req);
    if (req.method === "POST" && req.headers.get("origin") !== u.origin) return json({ error: "Wrong site." }, 403);
    const c = /^\/api\/chain\/([1-9A-HJ-NP-Za-km-z]{4,44})(?:\/\w+)?$/.exec(u.pathname);
    if (c) { if (c[1] !== "verso" && !isKey(c[1])) return json({ error: "Not found." }, 404); if (req.headers.get("upgrade") && req.headers.get("origin") !== u.origin) return json({ error: "Wrong site." }, 403); const ask = () => env.CHAIN.get(env.CHAIN.idFromName(c[1])).fetch(req); return req.method === "GET" && u.search === "?list" ? shared(u, ctx, 30, ask) : ask(); }
    const ask = () => env.HUB.get(env.HUB.idFromName("main")).fetch(req), secs = { "/api/coins": 5, "/api/live": 20 }[u.pathname];
    return req.method === "GET" && (secs || !u.pathname.startsWith("/api/")) ? shared(u, ctx, secs, ask) : ask();
  },
};

// One object keeps the list of coins and their pictures. Launches are signed in the visitor's own wallet.
export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.hits = new Map(); this.dex = { at: 0 }; this.last = new Map();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS coins(mint TEXT PRIMARY KEY, at INTEGER, data TEXT);
      CREATE TABLE IF NOT EXISTS meta(id TEXT PRIMARY KEY, at INTEGER, data TEXT, type TEXT, img BLOB, used INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, at INTEGER, live INTEGER, data TEXT);`);
  }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  rpc(method, params) { return rpc(this.env, method, params); }
  // ---- what the chains ask for and report
  coin(mint) { const c = this.all("SELECT data FROM coins WHERE mint=?", mint)[0]; if (!c) return null; const d = JSON.parse(c.data); return { name: d.name, sym: d.sym }; }
  wrote(mint, h) { if (mint === "verso") return this.ctx.storage.kv.put("h", h); const c = this.all("SELECT data FROM coins WHERE mint=?", mint)[0]; if (c) { const d = JSON.parse(c.data); if (h > (d.h || 0)) this.sql.exec("UPDATE coins SET data=? WHERE mint=?", JSON.stringify({ ...d, h }), mint); } }
  // The secret every coin's fee wallet is made from. The first one used is kept for good: FUND_SEED if you set one,
  // otherwise the site makes its own here. It never leaves the server, and nothing may ever log or return it.
  get seed() {
    const kv = this.ctx.storage.kv; let s = kv.get("seed");
    if (!s) { s = String(this.env.FUND_SEED || ""); if (s.length < 32) s = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join(""); kv.put("seed", s); }
    return s;
  }
  get funds() { return this.env.CHAIN_FUND !== "off"; }
  get start() { return this.funds ? 0.008 : 0; } // what a launch puts into the fee wallet, so it can pay Solana's costs from the first trade
  // How much of this coin's creator fee is locked to its fee wallet? Read straight from Solana. 10000 is all of it.
  async split(mint) {
    const f = b58d((await wallet(this.seed, `fund:${mint}`)).address), d = (await this.rpc("getAccountInfo", [await splitOf(mint), { encoding: "base64", commitment: "confirmed" }])).value?.data?.[0]; if (!d) return 0;
    const b = b64d(d); for (let i = 0; i + 34 <= b.length; i++) if (b[i] === f[0] && f.every((x, k) => b[i + k] === x)) return b[i + 32] + b[i + 33] * 256; return 0;
  }
  get min() { const v = Number(this.env.MIN_BUY ?? 0); return v >= 0 && v < 50 ? v : 0; }
  limit(key, max, mins = 1) { const k = key + Math.floor(Date.now() / 6e4 / mins), n = (this.hits.get(k) || 0) + 1; if (this.hits.size > 5000) this.hits.clear(); this.hits.set(k, n); return n > max; }
  get fee() { const v = Number(this.env.FEE_SOL); return isKey(this.env.FEE_WALLET) && v > 0 && v <= 0.5 ? { fee: v, feeTo: this.env.FEE_WALLET } : { fee: 0, feeTo: "" }; }

  async fetch(req) {
    const u = new URL(req.url), p = u.pathname, ip = ipOf(req), q = u.searchParams;
    try {
      if (p.startsWith("/m/") || p.startsWith("/i/")) return this.file(p, u);
      if (this.limit("a" + ip, 120)) return json({ error: "Too many requests. Wait a minute." }, 429);
      if (req.method === "GET") {
        if (p === "/api/live") return json({ ...this.fee, min: this.min, funds: this.funds, start: this.start });
        if (p === "/api/coins") return json({ h: this.ctx.storage.kv.get("h") || 0, ca: isKey(String(this.env.CA || "").trim()) ? this.env.CA.trim() : "", x: /^https:\/\/(www\.)?(x|twitter)\.com\/\w+/.test(link(this.env.X_LINK)) ? link(this.env.X_LINK) : "", coins: await this.coins() });
        if (p === "/api/job") return json(this.job(q.get("id")));
        return json({ error: "Not found." }, 404);
      }
      if (req.method !== "POST" || Number(req.headers.get("content-length") || 0) > 16e5) return json({ error: "That's too big." }, 413);
      const b = await req.json().catch(() => ({}));
      if (p === "/api/meta") return await this.meta(b, u, ip);
      if (p === "/api/prep") { if (this.limit("p" + ip, 20)) return json({ error: "Slow down a little." }, 429); return await this.prep(b); }
      if (p === "/api/send") return await this.send(b, ip);
      if (p === "/api/hide") { if (this.limit("h" + ip, 10)) return json({ error: "Slow down a little." }, 429); if (!(await same(req.headers.get("x-admin-key"), this.env.ADMIN_KEY))) return json({ error: "Wrong key." }, 401);
        const c = this.all("SELECT data FROM coins WHERE mint=?", String(b.mint))[0]; if (!c) return json({ error: "That coin isn't on the list." }, 404); const d = JSON.parse(c.data); d.hide = !d.hide; this.sql.exec("UPDATE coins SET data=? WHERE mint=?", JSON.stringify(d), b.mint); return json({ ok: 1, hidden: d.hide }); }
      return json({ error: "Not found." }, 404);
    } catch (e) { console.error(p, e?.stack || e); return json({ error: this.trouble(e) }, 503); }
  }
  // says what is wrong with the Solana connection, and never repeats the link or the key
  trouble(e) {
    const m = String(e?.message || ""), n = /^Solana answered (\d{3})/.exec(m)?.[1] || e?.solana?.code;
    if (!String(this.env.RPC_URL || "").trim()) return "This site isn't connected to Solana yet.";
    if (/401|403/.test(String(n))) return "The site's Solana key was refused.";
    if (/isn't set up/.test(m)) return "The site's Solana link isn't right.";
    return `Solana didn't answer${n ? ` (${n})` : ""}. Try again in a moment.`;
  }
  file(p, u) {
    const id = /^\/[mi]\/([0-9a-f]{8})(?:[0-9a-f]{12})?$/.exec(p)?.[1], r = id && this.all("SELECT * FROM meta WHERE id=?", id)[0], h = { "access-control-allow-origin": "*", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" };
    if (!r) return new Response("Not found", { status: 404 });
    if (p[1] === "i") return new Response(r.img, { headers: { ...h, "content-type": r.type } });
    const d = JSON.parse(r.data);
    return new Response(JSON.stringify({ name: d.name, symbol: d.sym, description: d.desc, image: `${u.origin}/i/${id}`, showName: true, ...(d.x && { twitter: d.x }), ...(d.tg && { telegram: d.tg }), ...(d.prog && { program: d.prog }), website: d.web || `${u.origin}/` }), { headers: { ...h, "content-type": "application/json" } });
  }
  async coins() {
    const c = this.all("SELECT mint, at, data FROM coins ORDER BY at DESC LIMIT 80").map((r) => ({ ...JSON.parse(r.data), mint: r.mint, at: r.at })).filter((c) => !c.hide).slice(0, 60);
    const age = Date.now() - this.dex.at; if (c.length && (age > 6e4 || (age > 5000 && c[0].at > this.dex.at))) {
      this.dex.at = Date.now();
      try { const m = {}; for (let i = 0; i < c.length; i += 30) for (const x of await (await fetch(`${this.env.DEX_URL || "https://api.dexscreener.com"}/tokens/v1/solana/${c.slice(i, i + 30).map((x) => x.mint).join(",")}`, { signal: AbortSignal.timeout(5000) })).json()) { const k = x.baseToken?.address, o = (m[k] ??= { mc: 0, vol: 0, l: -1 }); o.vol += x.volume?.h24 || 0; if ((x.liquidity?.usd || 0) > o.l) { o.l = x.liquidity?.usd || 0; o.mc = x.marketCap || 0; } } this.dex.v = m; } catch (e) { console.error("dex", e.message); }
    }
    return c.map((x) => ({ ...x, img: `/i/${x.id}`, mc: this.dex.v?.[x.mint]?.mc || 0, vol: this.dex.v?.[x.mint]?.vol || 0 }));
  }
  async meta(b, u, ip) {
    const no = (e) => json({ error: e }, 400), name = text(b.name, 32), sym = text(b.sym, 10).toUpperCase(), m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.img || "");
    if (!name || new TextEncoder().encode(name).length > 32) return no("Give it a shorter name.");
    if (!/^\S{1,10}$/.test(sym) || new TextEncoder().encode(sym).length > 10) return no("Give it a ticker of up to 10 characters, with no spaces.");
    if (!m || m[2].length > 14e5) return no("That picture is too big, or isn't a PNG, JPG or WebP.");
    const img = b64d(m[2]), h = [...img.slice(0, 12)], t = h[0] === 0x89 && h[1] === 0x50 ? "png" : h[0] === 0xff && h[1] === 0xd8 ? "jpeg" : h[0] === 0x52 && h[8] === 0x57 && h[9] === 0x45 ? "webp" : "";
    if (t !== m[1]) return no("That file isn't really a picture.");
    let prog = ""; if (b.prog) try { compile(b.prog); prog = String(b.prog); } catch (e) { return no(e.message); }
    if (this.limit("m" + ip, 8, 60)) return json({ error: "You've made a lot of these. Try again in an hour." }, 429);
    this.sql.exec("DELETE FROM meta WHERE used=0 AND at<?", Date.now() - 3 * 36e5); // a launch is signed within minutes, so an unused picture can go after three hours
    if (this.all("SELECT COUNT(*) c FROM meta WHERE used=0")[0].c > 3000) return json({ error: "Too busy right now. Try again later." }, 503);
    const id = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => x.toString(16).padStart(2, "0")).join("");
    this.sql.exec("INSERT INTO meta(id,at,data,type,img) VALUES(?,?,?,?,?)", id, Date.now(), JSON.stringify({ name, sym, desc: text(b.desc, 400), x: link(b.x), tg: link(b.tg), web: link(b.web), col: COLOURS.includes(b.col) ? b.col : "cobalt", ...(prog && { prog, ph: await sha(prog) }) }), "image/" + t, img.buffer);
    return json({ id, uri: `${u.origin}/m/${id}${prog ? (await sha(prog)).slice(0, 12) : ""}` }); // the program's fingerprint is part of the link that gets written to Solana in the launch itself
  }
  async prep(b) {
    if (!isKey(b.user)) return json({ error: "That isn't a Solana wallet." }, 400);
    if (!(Number(b.buy) >= this.min)) return json({ error: `Your first buy needs to be at least ${this.min} SOL.` }, 400);
    const buy = Number(b.buy) || 0, f = this.fee, fund = this.funds && b.fund && isKey(b.mint) ? (await wallet(this.seed, `fund:${b.mint}`)).address : "", start = fund ? this.start : 0, [h, a, s] = await Promise.all([this.rpc("getLatestBlockhash", [{ commitment: "confirmed" }]), this.rpc("getMultipleAccounts", [[GLOBAL, FEES], { encoding: "base64" }]), this.rpc("getBalance", [b.user, { commitment: "confirmed" }])]), need = buy * 1.05 + f.fee + 0.012 + start;
    if (!a.value[0] || !a.value[1]) throw new Error("pump.fun settings missing");
    if (s.value / 1e9 < need) return json({ error: `This wallet has ${(s.value / 1e9).toFixed(3)} SOL. You need about ${need.toFixed(3)} to launch.` }, 400);
    return json({ blockhash: h.value.blockhash, until: h.value.lastValidBlockHeight, accounts: { global: a.value[0].data[0], fees: a.value[1].data[0] }, fund, start, ...f });
  }

  // ---- a launch, carried through even if the page is closed
  job(id) { const r = this.all("SELECT data FROM jobs WHERE id=?", String(id))[0]; if (!r) return { state: "unknown" }; const j = JSON.parse(r.data); return { state: j.state, mint: j.mint, why: j.why, sigs: j.txs.map((t) => sigOf(t)) }; }
  put(id, j) { this.sql.exec("INSERT INTO jobs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET live=excluded.live, data=excluded.data", id, Date.now(), j.state === "send" || j.state === "more" ? 1 : 0, JSON.stringify(j)); }
  async send(b, ip) {
    const id = String(b.id), m = this.all("SELECT used FROM meta WHERE id=?", id)[0], txs = Array.isArray(b.txs) ? b.txs : [];
    if (!m || m.used) return json({ error: "That launch was already used. Start again." }, 400);
    if (!txs.length || txs.length > 3 || !txs.every((t) => typeof t === "string" && t.length < 1700 && /^[A-Za-z0-9+/=]+$/.test(t)) || !(Number(b.until) > 0)) return json({ error: "Something is wrong with that transaction." }, 400);
    if (!new TextDecoder("latin1").decode(b64d(txs[0])).includes(`/m/${id}`)) return json({ error: "That transaction is for a different coin." }, 400);
    if (this.limit("s" + ip, 10)) return json({ error: "Slow down a little." }, 429);
    const old = this.all("SELECT data FROM jobs WHERE id=?", id)[0]; if (old && JSON.parse(old.data).state !== "failed") return json({ ok: 1 });
    try { await this.rpc("sendTransaction", [txs[0], { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 5 }]); } // Solana tries it first and refuses it if it would fail
    catch (e) { if (!e.solana) throw e; const l = (e.solana.data?.logs || []).join(" "); return json({ error: /insufficient|0x1\b/i.test(e.message + l) ? "There isn't enough SOL in that wallet." : /blockhash/i.test(e.message) ? "That took too long to sign. Try again." : "Solana refused it: " + text(e.message, 140) }, 400); }
    this.put(id, { state: "send", txs, until: Number(b.until), i: 0, holders: !!b.holders, split: !!b.split && this.funds && !!JSON.parse(this.all("SELECT data FROM meta WHERE id=?", id)[0].data).prog && txs.length > 1 });
    await this.ctx.storage.setAlarm(Date.now() + 1500);
    return json({ ok: 1 });
  }
  async alarm() {
    // Up to ten launches at the same time, the ones that waited longest first. Cloudflare allows 50 outside calls in one go, and a launch needs four at most.
    const r = this.all("SELECT id, data FROM jobs WHERE live=1").sort((a, b) => (this.last.get(a.id) || 0) - (this.last.get(b.id) || 0)).slice(0, 10), now = Date.now(); if (this.last.size > 500) this.last.clear();
    await Promise.all(r.map(async (r) => { this.last.set(r.id, now); try { await this.step(r.id, JSON.parse(r.data)); } catch (e) { console.error("job", r.id, e.message); } }));
    if (this.all("SELECT 1 FROM jobs WHERE live=1 LIMIT 1").length) await this.ctx.storage.setAlarm(Date.now() + 2000);
  }
  async step(id, j) {
    const raw = j.txs[j.i], sig = sigOf(raw), look = async () => (await this.rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }])).value[0];
    let s = await look();
    if (!s) { if ((await this.rpc("getBlockHeight", [{ commitment: "finalized" }])) <= j.until + 10) return void (await this.rpc("sendTransaction", [raw, { encoding: "base64", skipPreflight: true, maxRetries: 0 }]).catch(() => {})); s = await look(); }
    const bad = !s || s.err; if (!bad && !/confirmed|finalized/.test(s.confirmationStatus)) return;
    if (j.state === "more") {
      if (j.split && j.i === j.txs.length - 1) {
        if (!bad && (await this.split(j.mint)) === 10000) { const c = JSON.parse(this.all("SELECT data FROM coins WHERE mint=?", j.mint)[0].data); await this.env.CHAIN.get(this.env.CHAIN.idFromName(j.mint)).begin(j.mint, this.seed, c.prog); this.sql.exec("UPDATE coins SET data=? WHERE mint=?", JSON.stringify({ ...c, fund: 1 }), j.mint); }
        else j.why = (j.why ? j.why + " " : "") + "Your coin is live, but the last step didn't go through, so creator rewards go to your own wallet.";
      } else if (bad) j.why = "Your coin is live, but the first buy didn't go through. You can buy on pump.fun.";
      return this.next(id, j);
    }
    if (bad) { j.state = "failed"; j.why = s ? "Solana ran it and it failed, so no coin was made." : "It didn't reach Solana in time, so nothing was made. Try again."; return this.put(id, j); }
    const t = await this.rpc("getTransaction", [sig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]); if (!t) return;
    const k = t.transaction.message.accountKeys, sg = k.filter((x) => x.signer).map((x) => x.pubkey);
    if (sg.length !== 2 || !k.some((x) => x.pubkey === PUMP) || !(t.meta.postTokenBalances || []).some((x) => x.mint === sg[1])) { j.state = "failed"; j.why = "That wasn't a pump.fun launch."; return this.put(id, j); }
    const m = JSON.parse(this.all("SELECT data FROM meta WHERE id=?", id)[0].data);
    j.mint = sg[1];
    this.sql.exec("INSERT OR IGNORE INTO coins VALUES(?,?,?)", j.mint, Date.now(), JSON.stringify({ id, name: m.name, sym: m.sym, desc: m.desc, x: m.x, tg: m.tg, web: m.web, col: m.col, ...(m.prog && { prog: m.prog }), by: sg[0], ...(j.holders && { holders: 1 }) }));
    this.sql.exec("UPDATE meta SET used=1 WHERE id=?", id); return this.next(id, j);
  }
  async next(id, j) {
    if (j.i + 1 < j.txs.length) { j.i++; j.state = "more"; } else j.state = "done"; this.put(id, j);
    if (j.state === "more") await this.rpc("sendTransaction", [j.txs[j.i], { encoding: "base64", skipPreflight: true, maxRetries: 3 }]).catch(() => {});
  }
}
