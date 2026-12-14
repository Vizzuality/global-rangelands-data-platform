import type { LngLatBoundsLike } from "mapbox-gl";

import type { Bbox } from "@/components/map/types";
import type { GeocodingFeature } from "@/hooks/mapbox-geocoding";

export function getLocationLabel({ properties }: GeocodingFeature): string {
  if (properties.full_address) return properties.full_address;
  return [properties.name, properties.place_formatted].filter(Boolean).join(", ");
}

export function getLocationBounds([minLng, minLat, maxLng, maxLat]: Bbox): LngLatBoundsLike {
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}
