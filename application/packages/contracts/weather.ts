export const skies = ["Soleil", "Nuage", "Pluie", "Orage", "Tornade"] as const;
export type Sky = (typeof skies)[number];
export const regions = [
  "11",
  "24",
  "27",
  "28",
  "32",
  "44",
  "52",
  "53",
  "75",
  "76",
  "84",
  "93",
  "94",
  "01",
  "02",
  "03",
  "04",
  "06",
] as const;
export type Place = (typeof regions)[number];
export type Forecast = { sky: Sky; region: Place };
export type WeatherView = {
  revision: number;
  now: number;
  channel: string;
  open: boolean;
  until: number | null;
  answers: (Forecast & { name: string })[];
};
