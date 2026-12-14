import axios from "axios";

export const APIMapboxGeocoding = axios.create({
  baseURL: "https://api.mapbox.com/search/geocode/v6",
});
