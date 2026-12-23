// Live weather from Open-Meteo (no key), turned into what the sky shows.

const CODES = [
  [[0], "Clear", "☀️"],
  [[1], "Mostly clear", "🌤️"],
  [[2], "Partly cloudy", "⛅"],
  [[3], "Overcast", "☁️"],
  [[45, 48], "Fog", "🌫️"],
  [[51, 53, 55, 56, 57], "Drizzle", "🌦️"],
  [[61, 63, 65, 66, 67, 80, 81, 82], "Rain", "🌧️"],
  [[71, 73, 75, 77, 85, 86], "Snow", "🌨️"],
  [[95, 96, 99], "Thunderstorm", "⛈️"],
];

export function describe(code) {
  const hit = CODES.find(([codes]) => codes.includes(code));
  return hit ? { label: hit[1], icon: hit[2] } : { label: "Weather", icon: "🌡️" };
}

export function weatherURL(lat, lng) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: "temperature_2m,weather_code,cloud_cover,precipitation,snowfall,wind_speed_10m,wind_direction_10m,visibility",
    timezone: "auto",
    wind_speed_unit: "ms",
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

// effects maps an Open-Meteo response to the scene: cloud, rain and snow
// amounts (0–1), haze from visibility, gloom for dimming, and the wind
// vector (m/s toward east and north) that nudges the bird.
export function effects(res) {
  const c = res?.current || {};
  const code = c.weather_code ?? 0;
  const cover = Math.min(1, Math.max(0, (c.cloud_cover ?? 0) / 100));
  const snowy = [71, 73, 75, 77, 85, 86].includes(code) || (c.snowfall ?? 0) > 0;
  const wet = (c.precipitation ?? 0) > 0 || [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code);
  const amount = Math.min(1, Math.max(wet || snowy ? 0.25 : 0, (c.precipitation ?? 0) / 4));
  const vis = c.visibility ?? 24000;
  const haze = [45, 48].includes(code) ? 0.85 : Math.min(0.8, Math.max(0, (12000 - vis) / 12000));
  const from = ((c.wind_direction_10m ?? 0) * Math.PI) / 180;
  const speed = c.wind_speed_10m ?? 0;
  return {
    ...describe(code),
    temp: c.temperature_2m,
    clouds: cover,
    rain: wet && !snowy ? amount : 0,
    snow: snowy ? amount : 0,
    haze,
    gloom: Math.min(1, cover * 0.6 + (wet || snowy ? 0.3 : 0) + ([95, 96, 99].includes(code) ? 0.2 : 0)),
    windSpeed: speed,
    wind: { e: -speed * Math.sin(from), n: -speed * Math.cos(from) },
    offset: res?.utc_offset_seconds ?? 0,
    timezone: res?.timezone || "",
    elevation: res?.elevation ?? 0,
  };
}

const SNOW = [71, 73, 75, 77, 85, 86];

// batchURL asks for the current weather in many places at once.
export function batchURL(places) {
  const q = new URLSearchParams({
    latitude: places.map((p) => p.lat.toFixed(3)).join(","),
    longitude: places.map((p) => p.lng.toFixed(3)).join(","),
    current: "temperature_2m,weather_code,snowfall,snow_depth",
    timezone: "auto",
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

// briefs turns a batch response (one result per place, in order) into a
// short summary for each city card.
export function briefs(res) {
  const list = Array.isArray(res) ? res : res ? [res] : [];
  return list.map((r) => {
    const c = r?.current || {};
    const code = c.weather_code ?? -1;
    return {
      ...describe(code),
      temp: c.temperature_2m,
      snowing: SNOW.includes(code) || (c.snowfall ?? 0) > 0,
      snowOnGround: (c.snow_depth ?? 0) >= 0.02,
    };
  });
}
