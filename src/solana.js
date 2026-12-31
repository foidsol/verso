const AL = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58d(s) {
  if (typeof s !== "string" || !s || s.length > 100) throw new Error("bad base58");
  const out = [];
  for (const ch of s) {
    let c = AL.indexOf(ch);
    if (c < 0) throw new Error("bad base58");
    for (let i = 0; i < out.length; i++) { c += out[i] * 58; out[i] = c & 255; c >>= 8; }
    while (c) { out.push(c & 255); c >>= 8; }
  }
  for (const ch of s) { if (ch !== "1") break; out.push(0); }
  return new Uint8Array(out.reverse());
}
export function b58e(b) {
  const d = [];
  for (const x of b) { let c = x; for (let i = 0; i < d.length; i++) { c += d[i] << 8; d[i] = c % 58; c = (c / 58) | 0; } while (c) { d.push(c % 58); c = (c / 58) | 0; } }
  let s = ""; for (const x of b) { if (x) break; s += "1"; }
  return s + d.reverse().map((x) => AL[x]).join("");
}
export const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
export const rand = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const isWallet = (w) => { try { return b58d(w).length === 32; } catch { return false; } };
export async function verify(wallet, msg, sigB64) {
  try {
    const sig = b64d(sigB64);
    if (sig.length !== 64) return false;
    const key = await crypto.subtle.importKey("raw", b58d(wallet), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, sig, new TextEncoder().encode(msg));
  } catch { return false; }
}
export async function same(a, b) { return !!a && !!b && (await sha(a)) === (await sha(b)); }
export const b64e = (b) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
// A wallet of the site's own, worked out from the secret and a name. The same secret and name always give the same wallet.
export async function wallet(secret, name) {
  const seed = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secret}:${name}`))), der = new Uint8Array(48);
  der.set([48, 46, 2, 1, 0, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32]); der.set(seed, 16);
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "Ed25519" }, true, ["sign"]), x = (await crypto.subtle.exportKey("jwk", key)).x.replace(/-/g, "+").replace(/_/g, "/");
  return { address: b58e(b64d(x + "=")), sign: async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", key, m)) };
}
// A small tip, so Solana takes our payouts straight away instead of leaving them waiting. With it, each one costs FEE.
export const FEE = 10000; const BUDGET = "ComputeBudget111111111111111111111111111111";
const tip = (at, units, price) => { const a = new Uint8Array(5), b = new Uint8Array(9); a[0] = 2; new DataView(a.buffer).setUint32(1, units, true); b[0] = 3; new DataView(b.buffer).setBigUint64(1, BigInt(price), true); return [at, 0, 5, ...a, at, 0, 9, ...b]; };
export async function transferTx(key, to, lamports, blockhash) {
  const data = new Uint8Array(12), v = new DataView(data.buffer); v.setUint32(0, 2, true); v.setBigUint64(4, BigInt(lamports), true);
  const msg = Uint8Array.from([1, 0, 2, 4, ...b58d(key.address), ...b58d(to), ...new Uint8Array(32), ...b58d(BUDGET), ...b58d(blockhash), 3, ...tip(3, 1000, 5000000), 2, 2, 0, 1, 12, ...data]);
  const sig = await key.sign(msg);
  return { raw: b64e(Uint8Array.from([1, ...sig, ...msg])), sig: b58e(sig) };
}

// ---- paying out in the coin
const P = 2n ** 255n - 19n, DD = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const pw = (b, e) => { let r = 1n; b %= P; for (; e; e >>= 1n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; } return r; };
export const onCurve = (b) => { let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? b[i] & 127 : b[i]); if (y >= P) return false; const y2 = (y * y) % P, x2 = ((y2 - 1n + P) * pw(DD * y2 + 1n, P - 2n)) % P; return x2 === 0n || pw(x2, (P - 1n) / 2n) === 1n; };
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", te = new TextEncoder();
// The account a wallet keeps this coin in.
export async function coinAccount(owner, prog, mint) {
  return pda([b58d(owner), b58d(prog), b58d(mint)], ATA);
}
export async function pda(parts, prog) {
  for (let n = 255; n >= 0; n--) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from([...parts.flatMap((p) => [...p]), n, ...b58d(prog), ...te.encode("ProgramDerivedAddress")])));
    if (!onCurve(h)) return b58e(h);
  }
  throw new Error("No address");
}
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", PFEE = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ";
export const splitOf = (mint) => pda([te.encode("sharing-config"), b58d(mint)], PFEE), vaultOf = (who) => pda([te.encode("creator-vault"), b58d(who)], PUMP);
// RPC_URL can be a full link or just a Helius key. Errors must never repeat it, because the page can see them.
export const node = (v) => { v = String(v || "").trim().replace(/^["']|["']$/g, ""); return !v ? "https://solana-rpc.publicnode.com" : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? `https://mainnet.helius-rpc.com/?api-key=${v}` : /^https?:\/\//i.test(v) ? v : /^[\w-]+(\.[\w-]+)+\//.test(v) ? "https://" + v : v; };
export async function rpc(env, method, params) {
  const r = await fetch(node(env.RPC_URL), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(7000) }).catch((e) => { throw new Error(e?.name === "TimeoutError" ? "Solana took too long to answer" : "The Solana connection isn't set up properly"); }), j = await r.json().catch(() => ({}));
  if (j.error) throw Object.assign(new Error(j.error.message), { solana: j.error });
  if (!r.ok) throw new Error(`Solana answered ${r.status}`);
  return j.result;
}
export async function coinTx(key, c, to, amount, blockhash) {
  const dst = await coinAccount(to, c.prog, c.mint), n = new Uint8Array(8); new DataView(n.buffer).setBigUint64(0, BigInt(amount), true);
  // 0 us, 1 our coins, 2 theirs, 3 their wallet, 4 the coin, 5 system, 6 token program, 7 account program, 8 the tip
  const keys = [key.address, c.acct, dst, to, c.mint, "11111111111111111111111111111111", c.prog, ATA, BUDGET];
  const msg = Uint8Array.from([1, 0, 6, 9, ...keys.flatMap((k) => [...b58d(k)]), ...b58d(blockhash), 4, ...tip(8, 150000, 40000), 7, 6, 0, 2, 3, 4, 5, 6, 1, 1, 6, 4, 1, 4, 2, 0, 10, 12, ...n, c.dec]);
  const sig = await key.sign(msg);
  return { raw: b64e(Uint8Array.from([1, ...sig, ...msg])), sig: b58e(sig) };
}

// ---- pump.fun: moving a coin's creator fees to its fund, and buying the coin on its curve. test/pump.mjs checks both against pump.fun's own kit.
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", SYS = "11111111111111111111111111111111", WSOL = "So11111111111111111111111111111111111111112";
export const GLOBAL = "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf", EVENTS = "Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1", VOLUME = "Hq2wp8uJ9jCPsYgNHex8RtqdvMPfVGoYwjvF1ATiwn2Y", FEE_CONF = "8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt";
export const curveOf = (mint) => pda([te.encode("bonding-curve"), b58d(mint)], PUMP);
export function curve(data) { const b = b64d(data), v = new DataView(b.buffer), n = (o) => Number(v.getBigUint64(o, true)); return { tok: n(8), sol: n(16), left: n(24), done: b[48] === 1, may: b[81] === 1, unswept: b.length >= 133 ? n(125) : 0 }; }
// The two addresses a buy has to pay pump.fun's fees to. pump.fun can change them, so they are read from its own settings each time.
export function feesTo(global, may) { const b = b64d(global), k = (o) => b58e(b.slice(o, o + 32)); return [k(may ? 483 : 41), k(741)]; }
const u64 = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return [...b]; }, S = (k) => [k, 1, 1], W = (k) => [k, 0, 1], R = (k) => [k, 0, 0], bytes = (h) => h.match(/../g).map((x) => parseInt(x, 16));
export async function collectIx(payer, mint, unswept, fund) {
  const c = await curveOf(mint), sc = await splitOf(mint), v = await vaultOf(sc), end = [R(EVENTS), R(PUMP)];
  return [...(unswept ? [{ p: PUMP, k: [S(payer), R(GLOBAL), R(mint), R(WSOL), R(TOKEN), R(ATA), R(SYS), W(c), W(await coinAccount(c, TOKEN, WSOL)), W(v), W(await coinAccount(v, TOKEN, WSOL)), ...end], d: bytes("20f6bf3408c949ba") }] : []), { p: PUMP, k: [R(mint), R(c), R(sc), W(v), R(SYS), ...end, W(fund)], d: bytes("a572670079cef751") }];
}
export async function buyIx(user, mint, coins, most, [feeTo, buyback]) {
  const c = await curveOf(mint);
  return { p: PUMP, k: [R(GLOBAL), W(feeTo), R(mint), W(c), W(await coinAccount(c, T22, mint)), W(await coinAccount(user, T22, mint)), S(user), R(SYS), R(T22), W(await vaultOf(await splitOf(mint))), R(EVENTS), R(PUMP), R(VOLUME), W(await pda([te.encode("user_volume_accumulator"), b58d(user)], PUMP)), R(FEE_CONF), R(PFEE), R(await pda([te.encode("bonding-curve-v2"), b58d(mint)], PUMP)), W(buyback)], d: [...bytes("66063d1201daebea"), ...u64(coins), ...u64(most), 1, 0] };
}
export const payIx = (from, to, lamports) => ({ p: SYS, k: [S(from), W(to)], d: [2, 0, 0, 0, ...u64(lamports)] });
export const holdIx = async (payer, owner, mint) => ({ p: ATA, k: [S(payer), W(await coinAccount(owner, T22, mint)), R(owner), R(mint), R(SYS), R(T22)], d: [1] });
// Puts instructions into one transaction and signs it with each key. The first key pays, "units x price" is the tip.
export async function pack(keys, ixs, blockhash, units, price) {
  const lim = new Uint8Array(5), pr = new Uint8Array(9), m = new Map([[keys[0].address, [1, 1]]]); lim[0] = 2; new DataView(lim.buffer).setUint32(1, units, true); pr[0] = 3; new DataView(pr.buffer).setBigUint64(1, BigInt(price), true);
  const all = [{ p: BUDGET, k: [], d: [...lim] }, { p: BUDGET, k: [], d: [...pr] }, ...ixs], add = (k, s, w) => { const o = m.get(k) || [0, 0]; m.set(k, [o[0] | s, o[1] | w]); };
  for (const x of all) { for (const [k, s, w] of x.k) add(k, s, w); add(x.p, 0, 0); }
  const L = [...m].map(([k, f], i) => ({ k, s: f[0], w: f[1], i })).sort((a, b) => b.s - a.s || b.w - a.w || a.i - b.i), at = (k) => L.findIndex((x) => x.k === k), n = (f) => L.filter(f).length;
  const msg = Uint8Array.from([n((x) => x.s), n((x) => x.s && !x.w), n((x) => !x.s && !x.w), L.length, ...L.flatMap((x) => [...b58d(x.k)]), ...b58d(blockhash), all.length, ...all.flatMap((x) => [at(x.p), x.k.length, ...x.k.map(([k]) => at(k)), x.d.length, ...x.d])]);
  const signers = L.filter((x) => x.s), sigs = []; for (const x of signers) sigs.push(await keys.find((k) => k.address === x.k).sign(msg));
  const raw = Uint8Array.from([sigs.length, ...sigs.flatMap((s) => [...s]), ...msg]); if (raw.length > 1232) throw new Error("Too big for Solana"); return { raw: b64e(raw), sig: b58e(sigs[0]) };
}
// Up to ten people paid in one transaction. Each of them already has an account for the coin.
export const giveIx = (from, owner, mint, to, coins) => ({ p: T22, k: [W(from), R(mint), W(to), S(owner)], d: [12, ...u64(coins), 6] });
export const burnIx = (from, owner, mint, coins) => ({ p: T22, k: [W(from), W(mint), S(owner)], d: [15, ...u64(coins), 6] });
export const noteIx = (who, text) => ({ p: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", k: [S(who)], d: [...te.encode(text)] });
// Everybody who holds the coin, biggest first. Needs a real RPC like Helius: most free ones won't list holders.
export async function holders(env, mint) {
  const l = await rpc(env, "getProgramAccounts", [T22, { encoding: "base64", commitment: "confirmed", filters: [{ memcmp: { offset: 0, bytes: mint } }], dataSlice: { offset: 32, length: 40 } }]), m = new Map();
  for (const x of l) { const d = b64d(x.account.data[0]); if (d.length < 40) continue; const w = b58e(d.slice(0, 32)), n = Number(new DataView(d.buffer).getBigUint64(32, true)); if (n > (m.get(w)?.n || 0)) m.set(w, { w, acct: x.pubkey, n }); }
  return [...m.values()].sort((a, b) => b.n - a.n);
}
export const fundAccount = (owner, mint) => coinAccount(owner, T22, mint);
// How long a chain waits before it looks at the price again: a minute while it's trading, longer once it goes quiet.
// It works from what is saved, because Cloudflare clears memory between looks. It also wakes up in time for an hourly rule that can afford to run.
export function pace(f, now) {
  const S = f.s, HR = 36e5, quiet = now - (f.moved || S.reads.at(-1)?.[0] || S.from), sol = f.grad ? 0 : f.have || 0; let rest = quiet < 2 * HR ? 6e4 : quiet < 24 * HR ? 3e5 : HR;
  S.rules.forEach((r, i) => { if (r.k === "every" && ((sol * r.p) / 100 >= 5e6 || (r.act !== "buy" && (S.pot * r.p) / 100 >= 1e9))) rest = Math.min(rest, Math.max(6e4, (S.last[i] || S.from) + r.n * S.hour - now + 1000)); });
  return rest;
}
// ---- the chain's own rules. The page has exactly the same ones, so anyone can check it.
export const chainId = (key) => sha("verso:" + key);
// Every block is a record signed by the chain's own wallet. "k" says what kind.
export const words = (c, x) => `Verso record\n\nCoin: ${c.key}\nRecord: ${x.v}\nNumber: ${x.n}`;
export const blockHash = (b) => sha(JSON.stringify([b.h, b.t, b.prev, b.w, b.n, b.m, b.sig, ...(b.k ? [b.k] : [])]));
