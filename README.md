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

## Version and changes

The About screen shows the version and the last 20 changes. The build reads both from the git history (`build/changes.js`): every pull request merged with a merge commit is one version, and its title is the line people read in the app, so write it in plain English. Version 2.0 is pull request #130, the one-screen app.

## Data

Water and resupply points, paths and place names come from OpenStreetMap, asked for along each route. © OpenStreetMap contributors, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/).

The overlays "Marked trails" and "Mountain bike trails" come from [Waymarked Trails](https://waymarkedtrails.org) (CC BY-SA 3.0 DE). It allows them in open-source apps that earn no money, at a moderate rate of requests: keep the licence below, add no advertisements, and do not download these tiles in bulk.

The "Satellite" map is [Esri World Imagery](https://goto.arcgis.com/maps/World_Imagery), with a free ArcGIS Location Platform key (`src/satellite.js`) that has to be replaced once a year. Esri does not allow storing the images, so they are never saved for offline use.

"Sun and shade" is worked out in the browser (`src/shade.js`) from the position of the sun and the height data. Trees, buildings and clouds are not counted.

## Licence

[MIT](LICENSE)

## The earlier app with four steps

Until 29 December 2026 the app had four steps (Start, Route, Details, Results). The branch [`backup/live-app-2026-12-29`](https://github.com/ingoor/hike-planner/tree/backup/live-app-2026-12-29) is that version, complete: the app, the online storage for the sync, the tests and the publishing workflow. To bring it back, revert the merge of pull request #130 and merge the revert; the site is then rebuilt by itself. Both versions read the same plans in the browser.

The plans themselves are not in this repository. They are in the browsers of the devices: Menu → Your data → Download backup.
