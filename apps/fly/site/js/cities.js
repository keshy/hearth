// Cities with good photoreal 3D coverage. Each starts over a famous spot,
// facing (heading, degrees clockwise from north) something worth seeing.
// extrude marks cities where Google has only photos on flat ground, so
// OpenStreetMap's 3D buildings are added. snowy marks cities that usually
// see snow in winter.
export const REGIONS = ["Americas", "Europe", "Middle East & Africa", "Asia", "Oceania"];

export const CITIES = [
  { id: "san-jose", name: "San Jose", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Los_Angeles", lat: 37.3337, lng: -121.8907, heading: 320, about: "Downtown and the valley" },
  { id: "san-francisco", name: "San Francisco", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Los_Angeles", lat: 37.8070, lng: -122.4330, heading: 290, about: "Toward the Golden Gate Bridge" },
  { id: "new-york", name: "New York", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/New_York", lat: 40.6990, lng: -74.0250, heading: 25, about: "Up the harbor into Manhattan" },
  { id: "los-angeles", name: "Los Angeles", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Los_Angeles", lat: 34.1184, lng: -118.3004, heading: 150, about: "From Griffith Observatory to downtown" },
  { id: "chicago", name: "Chicago", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Chicago", lat: 41.8850, lng: -87.6000, heading: 270, about: "In off the lake to the Loop" },
  { id: "las-vegas", name: "Las Vegas", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Los_Angeles", lat: 36.0950, lng: -115.1740, heading: 0, about: "Up the Strip" },
  { id: "seattle", name: "Seattle", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Los_Angeles", lat: 47.6205, lng: -122.3493, heading: 160, about: "From the Space Needle" },
  { id: "washington", name: "Washington, D.C.", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/New_York", lat: 38.8893, lng: -77.0502, heading: 90, about: "Down the National Mall" },
  { id: "boston", name: "Boston", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/New_York", lat: 42.3550, lng: -71.0400, heading: 280, about: "In from the harbor" },
  { id: "miami", name: "Miami", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/New_York", lat: 25.7780, lng: -80.1300, heading: 260, about: "Miami Beach across the bay" },
  { id: "honolulu", name: "Honolulu", country: "USA", flag: "🇺🇸", region: "Americas", tz: "Pacific/Honolulu", lat: 21.2760, lng: -157.8300, heading: 110, about: "Waikiki to Diamond Head" },
  { id: "toronto", name: "Toronto", country: "Canada", flag: "🇨🇦", region: "Americas", tz: "America/Toronto", lat: 43.6300, lng: -79.3800, heading: 345, about: "Off the lake toward the CN Tower" },
  { id: "vancouver", name: "Vancouver", country: "Canada", flag: "🇨🇦", region: "Americas", tz: "America/Vancouver", lat: 49.2990, lng: -123.1400, heading: 120, about: "Stanley Park to downtown" },
  { id: "denver", name: "Denver", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Denver", lat: 39.7400, lng: -104.9800, heading: 280, about: "Downtown toward the Rockies", snowy: true },
  { id: "salt-lake-city", name: "Salt Lake City", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Denver", lat: 40.7600, lng: -111.9000, heading: 60, about: "Temple Square and the Wasatch", snowy: true },
  { id: "minneapolis", name: "Minneapolis", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Chicago", lat: 44.9810, lng: -93.2560, heading: 250, about: "Over the Mississippi to downtown", snowy: true },
  { id: "anchorage", name: "Anchorage", country: "USA", flag: "🇺🇸", region: "Americas", tz: "America/Anchorage", lat: 61.2181, lng: -149.9003, heading: 110, about: "Downtown toward the Chugach", snowy: true },
  { id: "montreal", name: "Montréal", country: "Canada", flag: "🇨🇦", region: "Americas", tz: "America/Toronto", lat: 45.5000, lng: -73.5500, heading: 300, about: "Old Port to Mount Royal", snowy: true },
  { id: "quebec-city", name: "Québec City", country: "Canada", flag: "🇨🇦", region: "Americas", tz: "America/Toronto", lat: 46.8050, lng: -71.1950, heading: 300, about: "Château Frontenac and the old walls", snowy: true },
  { id: "calgary", name: "Calgary", country: "Canada", flag: "🇨🇦", region: "Americas", tz: "America/Edmonton", lat: 51.0447, lng: -114.0719, heading: 270, about: "Downtown toward the Rockies", snowy: true },
  { id: "mexico-city", name: "Mexico City", country: "Mexico", flag: "🇲🇽", region: "Americas", tz: "America/Mexico_City", lat: 19.4326, lng: -99.1332, heading: 250, about: "From the Zócalo" },
  { id: "rio", name: "Rio de Janeiro", country: "Brazil", flag: "🇧🇷", region: "Americas", tz: "America/Sao_Paulo", lat: -22.9519, lng: -43.2105, heading: 110, about: "From Christ the Redeemer" },
  { id: "london", name: "London", country: "UK", flag: "🇬🇧", region: "Europe", tz: "Europe/London", lat: 51.5033, lng: -0.1196, heading: 75, about: "Down the Thames from the London Eye" },
  { id: "paris", name: "Paris", country: "France", flag: "🇫🇷", region: "Europe", tz: "Europe/Paris", lat: 48.8530, lng: 2.2860, heading: 45, about: "Along the Seine past the Eiffel Tower" },
  { id: "rome", name: "Rome", country: "Italy", flag: "🇮🇹", region: "Europe", tz: "Europe/Rome", lat: 41.8902, lng: 12.4922, heading: 300, about: "Colosseum and the Forum" },
  { id: "venice", name: "Venice", country: "Italy", flag: "🇮🇹", region: "Europe", tz: "Europe/Rome", lat: 45.4300, lng: 12.3450, heading: 300, about: "Over St Mark's and the canals" },
  { id: "barcelona", name: "Barcelona", country: "Spain", flag: "🇪🇸", region: "Europe", tz: "Europe/Madrid", lat: 41.4036, lng: 2.1744, heading: 210, about: "From the Sagrada Família to the sea" },
  { id: "amsterdam", name: "Amsterdam", country: "Netherlands", flag: "🇳🇱", region: "Europe", tz: "Europe/Amsterdam", lat: 52.3791, lng: 4.9003, heading: 200, about: "Over the canal rings" },
  { id: "berlin", name: "Berlin", country: "Germany", flag: "🇩🇪", region: "Europe", tz: "Europe/Berlin", lat: 52.5163, lng: 13.3777, heading: 90, about: "From the Brandenburg Gate" },
  { id: "prague", name: "Prague", country: "Czechia", flag: "🇨🇿", region: "Europe", tz: "Europe/Prague", lat: 50.0865, lng: 14.4114, heading: 290, about: "Charles Bridge to the castle" },
  { id: "oslo", name: "Oslo", country: "Norway", flag: "🇳🇴", region: "Europe", tz: "Europe/Oslo", lat: 59.9000, lng: 10.7400, heading: 20, about: "In off the fjord past the Opera", snowy: true },
  { id: "stockholm", name: "Stockholm", country: "Sweden", flag: "🇸🇪", region: "Europe", tz: "Europe/Stockholm", lat: 59.3200, lng: 18.0900, heading: 290, about: "Over Gamla Stan", snowy: true },
  { id: "helsinki", name: "Helsinki", country: "Finland", flag: "🇫🇮", region: "Europe", tz: "Europe/Helsinki", lat: 60.1620, lng: 24.9600, heading: 330, about: "The harbour and the Cathedral", snowy: true },
  { id: "reykjavik", name: "Reykjavík", country: "Iceland", flag: "🇮🇸", region: "Europe", tz: "Atlantic/Reykjavik", lat: 64.1450, lng: -21.9400, heading: 120, about: "The harbour to Hallgrímskirkja", snowy: true },
  { id: "zurich", name: "Zürich", country: "Switzerland", flag: "🇨🇭", region: "Europe", tz: "Europe/Zurich", lat: 47.3600, lng: 8.5450, heading: 340, about: "Up the lake into the old town", snowy: true },
  { id: "innsbruck", name: "Innsbruck", country: "Austria", flag: "🇦🇹", region: "Europe", tz: "Europe/Vienna", lat: 47.2620, lng: 11.3950, heading: 0, about: "The old town under the Nordkette", snowy: true },
  { id: "munich", name: "Munich", country: "Germany", flag: "🇩🇪", region: "Europe", tz: "Europe/Berlin", lat: 48.1374, lng: 11.5755, heading: 270, about: "From Marienplatz", snowy: true },
  { id: "vienna", name: "Vienna", country: "Austria", flag: "🇦🇹", region: "Europe", tz: "Europe/Vienna", lat: 48.2050, lng: 16.3800, heading: 300, about: "St. Stephen's and the Ring", snowy: true },
  { id: "istanbul", extrude: true, name: "Istanbul", country: "Türkiye", flag: "🇹🇷", region: "Europe", tz: "Europe/Istanbul", lat: 41.0086, lng: 28.9802, heading: 40, about: "Hagia Sophia and the Bosphorus" },
  { id: "dubai", name: "Dubai", country: "UAE", flag: "🇦🇪", region: "Middle East & Africa", tz: "Asia/Dubai", lat: 25.1900, lng: 55.2650, heading: 50, about: "Around the Burj Khalifa" },
  { id: "cairo", extrude: true, name: "Giza", country: "Egypt", flag: "🇪🇬", region: "Middle East & Africa", tz: "Africa/Cairo", lat: 29.9700, lng: 31.1250, heading: 30, about: "Over the pyramids" },
  { id: "cape-town", name: "Cape Town", country: "South Africa", flag: "🇿🇦", region: "Middle East & Africa", tz: "Africa/Johannesburg", lat: -33.9060, lng: 18.4210, heading: 200, about: "Toward Table Mountain" },
  { id: "mumbai", extrude: true, name: "Mumbai", country: "India", flag: "🇮🇳", region: "Asia", tz: "Asia/Kolkata", lat: 18.9440, lng: 72.8230, heading: 200, about: "Along Marine Drive" },
  { id: "delhi", extrude: true, name: "New Delhi", country: "India", flag: "🇮🇳", region: "Asia", tz: "Asia/Kolkata", lat: 28.6129, lng: 77.2295, heading: 270, about: "India Gate down Kartavya Path" },
  { id: "bengaluru", extrude: true, name: "Bengaluru", country: "India", flag: "🇮🇳", region: "Asia", tz: "Asia/Kolkata", lat: 12.9794, lng: 77.5910, heading: 180, about: "From Vidhana Soudha" },
  { id: "chennai", extrude: true, name: "Chennai", country: "India", flag: "🇮🇳", region: "Asia", tz: "Asia/Kolkata", lat: 13.0500, lng: 80.2824, heading: 0, about: "Up Marina Beach" },
  { id: "singapore", name: "Singapore", country: "Singapore", flag: "🇸🇬", region: "Asia", tz: "Asia/Singapore", lat: 1.2860, lng: 103.8545, heading: 120, about: "Marina Bay" },
  { id: "hong-kong", name: "Hong Kong", country: "China", flag: "🇭🇰", region: "Asia", tz: "Asia/Hong_Kong", lat: 22.2930, lng: 114.1700, heading: 90, about: "Across Victoria Harbour" },
  { id: "tokyo", name: "Tokyo", country: "Japan", flag: "🇯🇵", region: "Asia", tz: "Asia/Tokyo", lat: 35.6586, lng: 139.7454, heading: 10, about: "From Tokyo Tower" },
  { id: "kyoto", name: "Kyoto", country: "Japan", flag: "🇯🇵", region: "Asia", tz: "Asia/Tokyo", lat: 34.9949, lng: 135.7850, heading: 290, about: "Temples on the eastern hills" },
  { id: "sapporo", name: "Sapporo", country: "Japan", flag: "🇯🇵", region: "Asia", tz: "Asia/Tokyo", lat: 43.0605, lng: 141.3500, heading: 270, about: "Down Odori Park", snowy: true },
  { id: "seoul", name: "Seoul", country: "South Korea", flag: "🇰🇷", region: "Asia", tz: "Asia/Seoul", lat: 37.5512, lng: 126.9882, heading: 0, about: "From Namsan Tower" },
  { id: "sydney", name: "Sydney", country: "Australia", flag: "🇦🇺", region: "Oceania", tz: "Australia/Sydney", lat: -33.8500, lng: 151.2000, heading: 110, about: "The harbour, bridge and Opera House" },
  { id: "melbourne", name: "Melbourne", country: "Australia", flag: "🇦🇺", region: "Oceania", tz: "Australia/Melbourne", lat: -37.8180, lng: 144.9670, heading: 300, about: "Over the Yarra" },
];

// cityById finds a city, or undefined.
export function cityById(id) {
  return CITIES.find((c) => c.id === id);
}

// localTime is the wall-clock time in a timezone, like "4:12 PM".
export function localTime(tz, ms = Date.now()) {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(ms));
  } catch {
    return "";
  }
}
