import { LayersControl, TileLayer } from 'react-leaflet';
import { SATELLITE, SATELLITE_LAYER } from './satellite.js';

// The background maps to choose from, inside a LayersControl. shown: the name of the one switched on.
export function BaseLayers({ shown }) {
  return (
    <>
      <LayersControl.BaseLayer checked={shown === 'OpenTopoMap (topographic)'} name="OpenTopoMap (topographic)">
        <TileLayer
          url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
          maxZoom={17}
          crossOrigin="anonymous"
          attribution='Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'
        />
      </LayersControl.BaseLayer>
      <LayersControl.BaseLayer checked={shown === 'OpenStreetMap'} name="OpenStreetMap">
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
          crossOrigin="anonymous"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
      </LayersControl.BaseLayer>
      {SATELLITE_LAYER && (
        <LayersControl.BaseLayer checked={shown === SATELLITE} name={SATELLITE}>
          <TileLayer url={SATELLITE_LAYER.url} maxZoom={19} maxNativeZoom={SATELLITE_LAYER.maxZoom} errorTileUrl={SATELLITE_LAYER.errorTileUrl} attribution={SATELLITE_LAYER.attribution} />
        </LayersControl.BaseLayer>
      )}
    </>
  );
}
