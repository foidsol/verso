# Verso

A Solana launchpad. Coins launch on pump.fun. The launcher writes one to five rules for the coin's trading fees, and the coin's own blockchain follows them.

- `src/` the Worker: `index.js` (coins, launches), `chain.js` (one chain per coin), `vm.js` (the rules), `solana.js`
- `public/` what gets served. `index.html` and `art/` are made by `python3 site/build.py`
- `site/` the page's source
- `test/run.mjs` runs a whole launch and all three kinds of rule against a pretend Solana

## Cloudflare settings
Secrets: `RPC_URL` (Helius), `ADMIN_KEY`. Optional: `CA`, `X_LINK`, `FEE_SOL`, `FEE_WALLET`, `FUND_SEED`.
Never delete the Cloudflare project while a coin's chain still holds money.
