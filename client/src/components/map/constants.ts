// Required by the GISCO terms for the 2024 country boundaries in both basemap styles: https://ec.europa.eu/eurostat/web/gisco/geodata/administrative-units
export const BOUNDARIES_ATTRIBUTION =
  "© EuroGeographics for the administrative boundaries © UN-FAO";

export const DEFAULT_VIEW_STATE = {
  longitude: -3.2207287487196936,
  latitude: 43.29971784965869,
  zoom: 1.4968508510785945,
  pitch: 0,
  bearing: 0,
};

export const MAPBOX_STYLE = {
  dark: "mapbox://styles/grass2024/clvaofz0e00qi01qzfs5va44i",
  light: "mapbox://styles/grass2024/clvf7wk8i016201qu5fbjgrcv",
} as const;

export const mapStyleOptions = [
  {
    label: "Light",
    value: "light",
    icon: "/images/map-style/light.png",
  },
  {
    label: "Dark",
    value: "dark",
    icon: "/images/map-style/dark.png",
  },
];
