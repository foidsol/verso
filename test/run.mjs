// Runs the real Worker and the real page against a pretend Solana that checks every signature, and breaks things on purpose.
import http from "node:http"; import { spawn } from "node:child_process"; import { rmSync, readFileSync } from "node:fs"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
import { wallet, coinAccount, splitOf, vaultOf, curveOf } from "../src/solana.js";
const { VersionedTransaction, PublicKey } = createRequire(import.meta.url)("@solana/web3.js"), env = { ...process.env }; for (const k of Object.keys(env)) if (/proxy/i.test(k)) delete env[k];
const AL = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", e58 = (b) => { const d = []; for (const x of b) { let c = x; for (let i = 0; i < d.length; i++) { c += d[i] * 256; d[i] = c % 58; c = (c / 58) | 0; } while (c) { d.push(c % 58); c = (c / 58) | 0; } } let s = ""; for (const x of b) { if (x) break; s += "1"; } return s + d.reverse().map((x) => AL[x]).join(""); };
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", C = { tx: {}, h: 1000, drop: 0, fail: 0, sol: 5e9, L: {}, T: {}, own: {}, split: {}, sizes: [], down: false, cv: { tok: 1.073e15, sol: 30e9, left: 7.931e14, done: false, unswept: 0 } }, SEED = "test-seed-".repeat(5), T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", PFEE = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ", OWNER = "8UvLaWR9KCLFdkCRB1qLcBd62cnZQSoJcY4opujiCkfu", glob = readFileSync("test/global.txt", "utf8").trim();
let bridge; const cvb = () => { const b = Buffer.alloc(151); [C.cv.tok, C.cv.sol, C.cv.left].forEach((x, i) => b.writeBigUInt64LE(BigInt(Math.floor(x)), 8 + i * 8)); b[48] = C.cv.done ? 1 : 0; b.writeBigUInt64LE(BigInt(C.cv.unswept), 125); return b.toString("base64"); };
const ver = async (pk, sig, msg) => crypto.subtle.verify("Ed25519", await crypto.subtle.importKey("raw", pk, { name: "Ed25519" }, false, ["verify"]), sig, msg);
const mock = http.createServer(async (q, r) => {
  let b = ""; for await (const x of q) b += x; const send = (d, c = 200) => { r.writeHead(c, { "content-type": "application/json", "access-control-allow-origin": "*" }); r.end(JSON.stringify(d)); };
  if (q.url.startsWith("/tokens")) return send(q.url.split("/").pop().split(",").map((m) => ({ baseToken: { address: m }, marketCap: 32100, volume: { h24: 900 }, liquidity: { usd: 5 } })));
  if (C.down) return send({}, 500);
  const { method, params: p } = JSON.parse(b), ok = (result) => send({ jsonrpc: "2.0", id: 1, result }), no = (m) => send({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: m, data: { logs: [] } } });
  if (method === "sendTransaction") {
    const raw = Buffer.from(p[0], "base64"), t = VersionedTransaction.deserialize(raw), k = t.message.staticAccountKeys, n = t.message.header.numRequiredSignatures, sig = e58(t.signatures[0]); assert.ok(raw.length <= 1232, "too big for Solana");
    for (let i = 0; i < n; i++) if (!(await ver(k[i].toBytes(), t.signatures[i], t.message.serialize()))) { console.log("bad signature", i, "of", n, k.map((x) => x.toBase58().slice(0, 5)).join(" ")); return no("Transaction signature verification failure"); };
    if (C.tx[sig]) return ok(sig); if (C.refuse) return no("Transaction simulation failed: insufficient lamports"); if (C.drop > 0) { C.drop--; return ok(sig); }
C.sizes.push(raw.length); const err = C.fail > 0 ? (C.fail--, { x: 1 }) : null, keys = k.map((x) => x.toBase58()), pre = structuredClone(C.T), Lpre = structuredClone(C.L);
    if (!err) for (const x of t.message.compiledInstructions) { const pg = keys[x.programIdIndex], a = x.accountKeyIndexes.map((i) => keys[i]), d = Buffer.from(x.data);
      if (pg === "11111111111111111111111111111111" && d.readUInt32LE(0) === 2) { const l = Number(d.readBigUInt64LE(4)); if (C.L[a[0]] !== undefined) C.L[a[0]] -= l; C.L[a[1]] = (C.L[a[1]] || 0) + l; }
      if (pg === PUMP && d.toString("hex").startsWith("20f6bf34")) { C.L[a[9]] = (C.L[a[9]] || 890880) + C.cv.unswept; C.cv.unswept = 0; C.swept = (C.swept || 0) + 1; }
      if (pg === PUMP && d.toString("hex").startsWith("a5726700")) { if (C.cv.unswept) { C.tx[sig] = { err: { Custom: 6095 }, keys, n, text: "" }; return ok(sig); } C.L[a[7]] += C.L[a[3]] - 890880; C.L[a[3]] = 890880; }
      if (pg === PUMP && d.toString("hex").startsWith("66063d12") && a[6] === bridge) { const c = Number(d.readBigUInt64LE(8)), most = Number(d.readBigUInt64LE(16)), v = C.cv, cost = Math.ceil((c * v.sol) / (v.tok - c) * 1.0125); if (cost > most || C.slip > 0) { C.slip--; C.L = Lpre; C.tx[sig] = { err: { Custom: 6002 }, keys, n, text: "" }; return ok(sig); } v.sol += cost; v.tok -= c; v.left -= c; C.L[a[6]] -= cost; C.T[a[6]] = (C.T[a[6]] || 0) + c; C.buys = (C.buys || 0) + 1; }
      if (pg === ATA) C.own[a[1]] = a[2]; if (pg === PFEE) for (const y of a) C.split[y] = d;
      if (pg === T22 && (d[0] === 15 || d[0] === 8)) { const l = Number(d.readBigUInt64LE(1)); C.T[bridge] -= l; C.burned = (C.burned || 0) + l; }
      if (pg === T22 && d[0] === 12) { const l = Number(d.readBigUInt64LE(1)), to = C.own[a[2]]; if ((C.T[a[3]] || 0) < l) return no("insufficient funds"); C.T[a[3]] -= l; C.T[to] = (C.T[to] || 0) + l; } }
    { let u = 0, pr = 0; for (const x of t.message.compiledInstructions) if (keys[x.programIdIndex].startsWith("ComputeBudget")) { const d = Buffer.from(x.data); if (d[0] === 2) u = d.readUInt32LE(1); if (d[0] === 3) pr = Number(d.readBigUInt64LE(1)); } if (C.L[keys[0]] !== undefined) C.L[keys[0]] -= 5000 * n + Math.ceil((u * pr) / 1e6); if (n === 1 && keys.includes("11111111111111111111111111111111") && keys.length === 4) C.tips = (C.tips || 0) + (u * pr > 0 ? 1 : 0); }
    const bal = (m) => Object.entries(m).map(([owner, n]) => ({ owner, mint: C.mint, uiTokenAmount: { amount: String(n) } }));
    C.tx[sig] = { err, keys, n, text: raw.toString("latin1"), pre: bal(pre), post: bal(C.T) }; return ok(sig);
  }
  if (method === "getProgramAccounts") return ok(await Promise.all(Object.entries(C.T).map(async ([w, n]) => { const pubkey = await coinAccount(w, T22, C.mint), b = Buffer.alloc(40); C.own[pubkey] = w; Buffer.from(new PublicKey(w).toBytes()).copy(b); b.writeBigUInt64LE(BigInt(n), 32); return { pubkey, account: { data: [b.toString("base64"), "base64"] } }; })));
  if (method === "getAccountInfo" && p[0] === C.curve) return ok({ value: { data: [cvb(), "base64"] } });
  if (method === "getAccountInfo" && p[0] === "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf") return ok({ value: { data: [glob, "base64"] } });
  if (method === "getLatestBlockhash") return ok({ value: { blockhash: e58(crypto.getRandomValues(new Uint8Array(32))), lastValidBlockHeight: C.h + 100 } });
  if (method === "getMultipleAccounts" && p[1]?.dataSlice) return ok({ value: p[0].map((k) => (k === C.curve ? { lamports: 1, data: [cvb(), "base64"] } : C.L[k] ? { lamports: C.L[k], data: ["", "base64"] } : null)) });
  if (method === "getMultipleAccounts") return ok({ value: [{ data: [glob, "base64"] }, { data: ["", "base64"] }] });
  if (method === "getBalance") return ok({ value: C.L[p[0]] ?? C.sol }); if (method === "getBlockHeight") return ok(C.h);
  if (method === "getEpochInfo") return ok({ blockHeight: 463700000 + Math.floor(Date.now() / 400) % 1e5, epoch: 1125 }); if (method === "getRecentPerformanceSamples") return ok([{ numTransactions: 104143, numSlots: 276, samplePeriodSecs: 60 }]);
  if (method === "getSignatureStatuses") return ok({ value: p[0].map((s) => (C.tx[s] ? { err: C.tx[s].err, confirmationStatus: "finalized" } : null)) });
  if (method === "getTransaction") { const t = C.tx[p[0]]; return ok(t && { meta: { err: t.err, preTokenBalances: t.pre, postTokenBalances: t.keys.includes(PUMP) && t.n === 2 && !t.keys.includes(bridge) ? [{ mint: t.keys[1], uiTokenAmount: { amount: "0" } }] : t.post }, transaction: { message: { accountKeys: t.keys.map((pubkey, i) => ({ pubkey, signer: i < t.n })) } } }); }
  if (method === "getTokenAccountsByOwner") return ok({ value: C.T[p[0]] === undefined ? [] : [{ pubkey: await coinAccount(p[0], T22, p[1].mint), account: { owner: T22, data: { parsed: { info: { tokenAmount: { amount: String(C.T[p[0]]), decimals: 6 } } } } } }] });
  if (method === "getSignaturesForAddress") return ok(Object.entries(C.tx).filter(([, t]) => t.keys.includes(p[0])).reverse().map(([signature, t]) => ({ signature, err: t.err })));
  if (method === "getAccountInfo" && p[1].encoding === "base64" && C.split[p[0]]) return ok({ value: { data: [C.split[p[0]].toString("base64"), "base64"] } });
  if (method === "getAccountInfo" && bridge && p[0] === (await coinAccount(bridge, T22, C.mint))) return ok({ value: { data: { parsed: { info: { tokenAmount: { amount: String((C.T[bridge] || 0) - (C.lie || 0)) } } } } } });
  if (method === "getAccountInfo") return ok({ value: { data: { parsed: { type: "mint", info: { decimals: 6, supply: "1000000000000000", mintAuthority: null, freezeAuthority: null, extensions: [{ extension: "tokenMetadata", state: { name: "Yard Cat", symbol: "CAT" } }] } } } } }); ok(null);
}).listen(8899);
const U = "http://localhost:8898", nap = (s) => new Promise((r) => setTimeout(r, s * 1000)); let w, log = "", n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log("  ok ", m); };
rmSync(".wrangler/test", { recursive: true, force: true });
w = spawn("npx", ["wrangler", "dev", "--port", "8898", "--persist-to", ".wrangler/test", "--var", "RPC_URL:http://127.0.0.1:8899/", "--var", "DEX_URL:http://127.0.0.1:8899", "--var", "TEST_FAST:400"], { env, detached: true }); w.stdout.on("data", (d) => (log += d)); w.stderr.on("data", (d) => (log += d));
const api = async (p) => (await fetch(U + p)).json();
try {
  for (let i = 0; i < 60; i++) try { await fetch(U + "/api/coins"); break; } catch { await nap(0.5); }
  const page = spawn("python3", ["test/page.py"]), wait = {}; let buf = ""; page.stderr.on("data", (d) => process.stderr.write(d)); page.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const [k, ...v] = buf.slice(0, i).split("\t"); buf = buf.slice(i + 1); if (k === "ERR") console.log("PAGE ERROR", v.join(" ")); (wait[k] ??= []).push(v.join("\t")); } });
  const got = async (k, s = 60) => { for (let i = 0; i < s * 5; i++) { if (wait[k]?.length) return wait[k].shift(); await nap(0.2); } throw new Error("page never said " + k); };
  ok(/first coin goes here/.test(await got("empty")), "an empty list before the first launch"); ok(/picture/.test(await got("nopic")), "the form asks for what's missing"); ok(/cancelled/.test(await got("cancel")) && !Object.keys(C.tx).length, "saying no in the wallet sends nothing");
  const mint = (C.mint = await got("mint")); C.curve = await curveOf(mint); const t = Object.values(C.tx), user = t[0].keys[0], CH = "/api/chain/" + mint; ok(t[0].keys[1] === mint && C.sizes.every((x) => x <= 1232), "a launch from the page lands, sizes " + C.sizes.join(", "));
  let k; const see = async (f, s = 60) => { for (let i = 0; i < s; i++) { k = await api(CH); if (f(k)) return k; await nap(1); } console.log(JSON.stringify(k).slice(0, 1500)); throw new Error("never: " + f); };
  await see((k) => k.h > 0); bridge = k.fees.fund; const sp = C.split[await splitOf(mint)], fb = Buffer.from(new PublicKey(bridge).toBytes()); ok(sp.readUInt16LE(sp.indexOf(fb) + 32) === 10000, "all trading fees are locked to the coin's chain"); ok(JSON.parse(k.blocks[0].v).src === k.fees.src && /hits a new high/.test(k.fees.src), "the rules are in block 1");
  C.T[user] = 5e12; C.cv.unswept = 2e9; await see((k) => k.fees.sol > 1e9); await see((k) => k.fees.runs[2] > 0); console.log("  reads", k.blocks.map((b) => b.v.slice(0, 150)).join("\n        ")); ok(true, "fees are collected by themselves");
  const s0 = C.cv.sol, k0 = C.cv.tok; await nap(4); C.cv.sol = s0 * 0.8; C.cv.tok = k0 / 0.8; await see((k) => k.fees.runs[0] > 0, 40); ok(C.buys >= 1, "a drop of more than 20% buys the coin"); 
  C.cv.sol = s0 * 1.4; C.cv.tok = k0 / 1.4; await see((k) => k.fees.burned > 0); ok(C.burned >= k.fees.burned, "a new high burns coins"); await see((k) => k.fees.paid > 0, 90); ok(C.T[user] > 5e12, "an hour going by pays the holder, straight to their wallet");
  console.log("  chain has", k.h, "blocks; runs", k.fees.runs.join(", ")); ok(+(await got("live", 100)) > 3, "new blocks arrive on the open page by themselves"); const c = await got("check", 100); ok(/match/.test(c) && !/doesn't/.test(c), "the page runs the rules again and agrees: " + c); ok(/doesn't match/.test(await got("lie")), "and catches one changed block");
  console.log(n + " checks passed");
} catch (e) { console.log("FAILED", e.message, log.slice(-2500)); process.exitCode = 1; } finally { try { process.kill(-w.pid); } catch {} process.exit(); }
