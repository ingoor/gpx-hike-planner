# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

## Tests

`npm test` runs the tests of the sync between devices (`src/sync.js`). Its online storage is in [`server`](server/README.md).

## Data

`src/israelWaterData.json`: places with water in Israel, derived from OpenStreetMap on 17 December 2026. © OpenStreetMap contributors, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/). Used when the online water search fails.

`src/israelResupplyData.json`: shops and fuel stations in Israel, derived from OpenStreetMap on 21 December 2026. © OpenStreetMap contributors, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/). Used when the online resupply search fails.
