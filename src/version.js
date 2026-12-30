// What the build wrote into the app: its version and the latest changes (build/changes.js)
/* global __APP_INFO__ */
export const { version, preview, changes } = __APP_INFO__;
export const VERSION_TEXT = version ? `Version ${version}` : 'Version not known';
