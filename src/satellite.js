// Satellite images, Esri World Imagery, as a third background map.
//
// The key is public, like in any web map: Esri accepts it only from https://ingoor.github.io (its "Referrers"). It is valid
// for one year at most, then a new one has to be put here (this one: December 2026). Without a key the app does not offer the satellite view.
//
// Esri's agreement does not allow storing the images. So do not add this host to TILE_HOSTS in pwa/sw.js, nor this map to
// "Save map" or "Make available offline": those keep to the maps in TILE_LAYERS (TrailAnalyzer.jsx).
export const ESRI_KEY = import.meta.env?.VITE_ESRI_KEY
  ?? 'AAPTai9Fn8AN4l4XEBfSfK5KHIw..aWblKMYUVBMrcabuU6X8KwbCZheMQdGmFSOcoLTz4HZjMNt6bkZqk7CUxm7YhqdCVmY-W5J9K4CQukZs0VEym8eIALRTJBCuqxpcF400x1cSRQgX_jodNpk5X7NM17CyoigNOi55EDMMAP5eZS22XUcPMYMNwmTuvgQOrR4MYpfsv7kLXVNk1XS3qF9abVTmU4WjcQ8OMCx9jEzp2VB_VRRpB04StiAsrD2xNDeAcA1uOdJ2mCYjAT1_rvPoCEEZ';
export const SATELLITE = 'Satellite';

// Shown in place of an image that did not load: no connection, free amount of the month used up, or key too old
const MISSING = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cbd5e1"/><g font-family="sans-serif" font-size="13" fill="#334155" text-anchor="middle"><text x="128" y="118">Satellite image not loaded.</text><text x="128" y="138">Choose another map type,</text><text x="128" y="156">or try again later.</text></g></svg>')}`;

// maxZoom: the last zoom level with images of its own; closer up they are enlarged
export const SATELLITE_LAYER = ESRI_KEY && {
  url: `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(ESRI_KEY)}`,
  maxZoom: 18,
  errorTileUrl: MISSING,
  attribution: 'Powered by <a href="https://www.esri.com">Esri</a> | Sources: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
};
