import "./buffer.js"; import { Buffer } from "buffer";
import { Connection, ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction as mkAcct, createTransferCheckedInstruction as moveIx, getAssociatedTokenAddressSync as acctOf, TOKEN_2022_PROGRAM_ID as T22, NATIVE_MINT } from "@solana/spl-token";
import { OnlinePumpSdk, PUMP_SDK, GLOBAL_PDA, PUMP_FEE_CONFIG_PDA, getBuyTokenAmountFromSolAmount } from "@pump-fun/pump-sdk";
import BN from "bn.js";
// "holders" sends every creator fee to the coin's holders, for good.
// Builds one transaction in the browser: create the coin on pump.fun, and buy some of it if you asked to.
// Your wallet signs it. The coin's own address signs it too, with a key that is made here and never leaves this page.
export async function build({ user, name, symbol, uri, buy = 0, fee = 0, feeTo = "", fund = "", start = 0, holders = false, accounts, blockhash, mint = Keypair.generate() }) {
  const me = new PublicKey(user), lam = Math.round(buy * 1e9), ix = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200000 })], info = (d) => ({ data: Buffer.from(d, "base64") });
  const pack = (list) => { const t = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: list }).compileToV0Message()); try { return t.serialize().length <= 1232 ? t : null; } catch { return null; } };
  const tail = fee > 0 && feeTo ? [SystemProgram.transfer({ fromPubkey: me, toPubkey: new PublicKey(feeTo), lamports: Math.round(fee * 1e9) })] : [], P = { mint: mint.publicKey, name, symbol, uri, creator: me, user: me, mayhemMode: false, holderReward: holders };
  let txs, coins = 0;
  if (lam > 0) {
    const global = PUMP_SDK.decodeGlobal(info(accounts.global)), feeConfig = accounts.fees ? PUMP_SDK.decodeFeeConfig(info(accounts.fees)) : null, amount = getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: new BN(lam) });
    coins = amount.toNumber() / 1e6;
    const all = await PUMP_SDK.createV2AndBuyInstructions({ ...P, global, amount, solAmount: new BN(Math.ceil(lam * 1.05)) }), one = pack([...ix, ...all, ...tail]);
    txs = one ? [one] : [pack([...ix, all[0], ...tail]) || pack([ix[0], all[0]]), pack([...ix, ...all.slice(1)])]; // too big for one, so launch first and buy straight after
  } else txs = [pack([...ix, await PUMP_SDK.createV2Instruction(P), ...tail])];
  if (fund) txs.push(pack([...ix, await sweep(me, mint.publicKey), ...(await split(me, mint.publicKey, fund)), ...open(me, fund, start)])); // last, because the split changes where creator fees go
  if (txs.some((t) => !t)) throw new Error("That name is too long to fit. Try a shorter one.");
  return { txs, mint, coins };
}
// All of the creator fee to the coin's own chain. pump.fun lets this be set once and never changed.
const split = async (me, mint, fund) => [await PUMP_SDK.createFeeSharingConfig({ creator: me, mint, pool: null }), await PUMP_SDK.updateFeeShares({ authority: me, mint, currentShareholders: [me], newShareholders: [{ address: new PublicKey(fund), shareBps: 10000 }], bondingCurveComplete: false })];
// Pays for the chain in the same transaction as the split, so you can never pay without getting it.
const open = (me, fund, sol) => (sol > 0 ? [SystemProgram.transfer({ fromPubkey: me, toPubkey: new PublicKey(fund), lamports: Math.round(sol * 1e9) })] : []);
// Any trade leaves a creator fee waiting, even your own first buy. pump.fun refuses the split until that fee has been moved.
const sweep = (me, mint) => PUMP_SDK.sweepCreatorFeeInstruction({ payer: me, mint, creator: me, quoteMint: NATIVE_MINT });
const online = () => new Connection(location.origin + "/api/rpc", { commitment: "confirmed", wsEndpoint: "ws://localhost:1" }), one = (me, blockhash, list) => new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100000 }), ...list] }).compileToV0Message());
export const newMint = () => Keypair.generate();
export async function addFund({ user, mint, fund, start = 0, blockhash }) { const me = new PublicKey(user), m = new PublicKey(mint); return one(me, blockhash, [await sweep(me, m), ...(await split(me, m, fund)), ...open(me, fund, start)]); }
// Pays waiting creator fees out to where they're locked to go. Anyone can press this.
export async function payOut({ user, mint, blockhash }) { const me = new PublicKey(user); return one(me, blockhash, (await new OnlinePumpSdk(online()).buildDistributeCreatorFeesInstructions(new PublicKey(mint), { payer: me })).instructions); }
export function bridgeIn({ user, mint, bridge, amount, blockhash }) { const me = new PublicKey(user), m = new PublicKey(mint), b = new PublicKey(bridge), to = acctOf(m, b, true, T22); return one(me, blockhash, [mkAcct(me, to, b, m, T22), moveIx(acctOf(m, me, true, T22), m, to, me, BigInt(amount), 6, [], T22)]); }
export const raw = (t) => Buffer.from(t.serialize()).toString("base64");
// The wallet signs first, then the coin's own key.
export function finish(signed, mint) { return signed.map((s, i) => { const t = VersionedTransaction.deserialize(s.serialize()); if (i === 0) t.sign([mint]); return Buffer.from(t.serialize()).toString("base64"); }); }
export const PDAS = { global: GLOBAL_PDA.toBase58(), fees: PUMP_FEE_CONFIG_PDA.toBase58() };
if (typeof window !== "undefined") window.YARD = { sweep, build, finish, newMint, addFund, payOut, bridgeIn, raw, PDAS };
