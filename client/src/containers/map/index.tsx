"use client";
import MapComponent from "@/components/map";
import { BOUNDARIES_ATTRIBUTION, MAPBOX_STYLE } from "@/components/map/constants";
import { AttributionControl } from "react-map-gl/mapbox";
import LayerManager from "./layer-manager";
import Navigation from "@/containers/navigation";
import MapStyles from "@/containers/navigation/map-style";
import Controls from "./controls";
import MapLayers from "@/containers/navigation/map-layers";
import { useSyncMapStyle } from "@/store/map";
import MapTooltip from "./popups";
import OpenStreetMapAttribution from "@/components/ui/openstreetmap-attribution";
import useSyncLayersOrder from "@/hooks/use-sync-layers-order";
import FeatureMarkers from "./feature-markers";

const Map = () => {
  const [mapStyle] = useSyncMapStyle();
  useSyncLayersOrder();
  return (
    <div className="h-full w-full">
      <MapComponent
        mapStyle={MAPBOX_STYLE[mapStyle]}
        projection={{
          name: "mercator",
        }}
        minZoom={2}
        maxZoom={14}
        logoPosition="bottom-left"
      >
        <AttributionControl
          customAttribution={BOUNDARIES_ATTRIBUTION}
          style={{ fontSize: "10px" }}
          position="bottom-right"
        />
        <LayerManager />
        <Controls />
        <FeatureMarkers />
        <MapTooltip />
      </MapComponent>

      <Navigation>
        <MapStyles />
        <MapLayers />
      </Navigation>
      <OpenStreetMapAttribution />
    </div>
  );
};

export default Map;
