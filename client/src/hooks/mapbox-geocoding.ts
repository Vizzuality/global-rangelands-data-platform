import { useQuery, UseQueryOptions } from "@tanstack/react-query";
import { AxiosResponse } from "axios";

import { Bbox } from "@/components/map/types";
import { env } from "@/env.mjs";
import { APIMapboxGeocoding } from "@/services/api/location-search";

export type GeocodingFeature = {
  id: string;
  properties: {
    name: string;
    place_formatted?: string;
    full_address?: string;
    bbox?: Bbox;
  };
};

type GeocodingResponse = {
  features: GeocodingFeature[];
};

const PLACE_TYPES = "country,region,district,place,locality";

export function useMapboxGeocodingLocations(
  params: {
    q: string;
    language: string;
    limit?: number;
  },
  queryOptions?: Partial<UseQueryOptions<GeocodingFeature[], Error>>,
) {
  const fetchLocations = () =>
    APIMapboxGeocoding.request({
      method: "GET",
      url: "/forward",
      params: {
        ...params,
        types: PLACE_TYPES,
        access_token: env.NEXT_PUBLIC_MAPBOX_TOKEN,
      },
    }).then((response: AxiosResponse<GeocodingResponse>) => response.data.features);

  return useQuery({
    queryKey: ["mapbox-geocoding", params],
    queryFn: fetchLocations,
    refetchOnWindowFocus: false,
    retry: false,
    // Mapbox temporary geocoding results may not be cached: https://docs.mapbox.com/api/search/geocoding/
    staleTime: 0,
    gcTime: 0,
    ...queryOptions,
  });
}
