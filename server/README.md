# Online storage for "Sync between devices" and sharing links

A small [Cloudflare Worker](https://developers.cloudflare.com/workers/) that keeps the encrypted saved plans of paired devices, and encrypted plans behind sharing links. It cannot read them: the pairing code stays on the devices, and the key of a shared plan is in the part of the link that browsers do not send. What it does and its limits are at the top of `src/index.js`.

- Try it here: `npm install`, then `npm run dev -- --var "ALLOWED_ORIGINS:http://localhost:5173"`. Start the app with `VITE_SYNC_ADDRESS=http://localhost:8787 npm run dev`.
- Cloudflare builds and deploys this folder from `main`. The app knows the address from `SYNC_ADDRESS` in `../src/syncControl.js`.
- Only the websites in `ALLOWED_ORIGINS` (`wrangler.jsonc`) get an answer.
- The class names `Pairing`, `Share` and `Gate` in `wrangler.jsonc` must not change: the stored plans belong to them.
