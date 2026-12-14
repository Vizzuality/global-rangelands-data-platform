import { describe, expect, it } from "vitest";

import type { GeocodingFeature } from "@/hooks/mapbox-geocoding";

import { getLocationBounds, getLocationLabel } from "./utils";

function feature(properties: GeocodingFeature["properties"]): GeocodingFeature {
  return { id: "id", properties };
}

describe("getLocationLabel", () => {
  it("uses the full address when Mapbox provides it", () => {
    expect(
      getLocationLabel(
        feature({
          name: "United States Virgin Islands",
          full_address: "US Virgin Islands",
        }),
      ),
    ).toBe("US Virgin Islands");
  });

  it("joins the name and its context when there is no full address", () => {
    expect(getLocationLabel(feature({ name: "Nairobi", place_formatted: "Kenya" }))).toBe(
      "Nairobi, Kenya",
    );
  });

  it("uses the name alone when there is no context", () => {
    expect(getLocationLabel(feature({ name: "Kenya" }))).toBe("Kenya");
  });
});

describe("getLocationBounds", () => {
  it("turns a Mapbox bbox into south-west and north-east lng/lat corners", () => {
    expect(getLocationBounds([36.664464, -1.437183, 37.104955, -1.160583])).toEqual([
      [36.664464, -1.437183],
      [37.104955, -1.160583],
    ]);
  });

  it("keeps the bbox Mapbox clamps at the antimeridian", () => {
    expect(getLocationBounds([19.606738, 41.185353, 179.9, 81.87084])).toEqual([
      [19.606738, 41.185353],
      [179.9, 81.87084],
    ]);
  });
});
