import { LayersControl, TileLayer } from 'react-leaflet';

// The two background maps to choose from, inside a LayersControl. shown: the name of the one switched on.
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
    </>
  );
}
