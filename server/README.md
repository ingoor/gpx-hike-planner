# Online storage for "Sync between devices"

A small [Cloudflare Worker](https://developers.cloudflare.com/workers/) that keeps the encrypted saved plans of paired devices. It cannot read them: the pairing code, which the keys are made from, stays on the devices. What it does and its limits are at the top of `src/index.js`.

- Try it here: `npm install`, then `npm run dev -- --var "ALLOWED_ORIGINS:http://localhost:5173"`. Start the app with `VITE_SYNC_ADDRESS=http://localhost:8787 npm run dev`.
- The app shows "Sync between devices" only when it knows the address of the storage, see `SYNC_ADDRESS` in `../src/syncControl.js`.
- The class names `Pairing` and `Gate` in `wrangler.jsonc` must not change: the stored plans belong to them.
