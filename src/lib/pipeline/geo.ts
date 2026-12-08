/** Tiny place-name dictionary for the rules engine and for cleaning AI output. Business geography only. */

const US_STATES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada",
  "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma",
  "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah",
  "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
];

const US_CITIES = [
  "los angeles", "san diego", "san jose", "san francisco", "sacramento", "phoenix", "tucson", "las vegas",
  "houston", "dallas", "austin", "san antonio", "denver", "miami", "orlando", "tampa", "jacksonville",
  "atlanta", "chicago", "boston", "new york city", "nyc", "philadelphia", "charlotte", "raleigh", "seattle",
  "portland", "salt lake city", "albuquerque", "nashville",
];

const UAE_PLACES = [
  "uae", "u.a.e", "united arab emirates", "emirates", "dubai", "abu dhabi", "sharjah", "ajman", "ras al khaimah",
  "rak", "fujairah", "umm al quwain", "al ain", "jumeirah", "dubai marina", "business bay", "jlt", "downtown dubai",
  "palm jumeirah", "deira", "dubai hills",
];

// Words that are also common English or other places' names ("reading", "kent", "birmingham") are left out on purpose.
const UK_PLACES = [
  "london", "manchester", "leeds", "liverpool", "bristol", "sheffield", "nottingham", "leicester", "edinburgh",
  "glasgow", "cardiff", "belfast", "newcastle upon tyne", "milton keynes", "yorkshire", "greater london",
  "west midlands", "greater manchester",
];

/** GCC outside the UAE, by country. */
const GCC_PLACES: Record<string, string[]> = {
  SA: ["riyadh", "jeddah", "dammam", "khobar", "al khobar", "makkah", "madinah"],
  QA: ["doha", "lusail", "al wakrah"],
  KW: ["kuwait city", "salmiya", "hawalli"],
  BH: ["manama", "muharraq", "seef"],
  OM: ["muscat", "salalah", "sohar"],
};

const COUNTRY_NAMES: Record<string, string> = {
  usa: "US",
  "u.s.": "US",
  "u.s.a.": "US",
  "united states": "US",
  "united states of america": "US",
  america: "US",
  us: "US",
  uae: "AE",
  "u.a.e": "AE",
  "u.a.e.": "AE",
  "united arab emirates": "AE",
  emirates: "AE",
  uk: "GB",
  "united kingdom": "GB",
  "great britain": "GB",
  england: "GB",
  ksa: "SA",
  "saudi arabia": "SA",
  qatar: "QA",
  kuwait: "KW",
  oman: "OM",
  bahrain: "BH",
  canada: "CA",
  australia: "AU",
  india: "IN",
  pakistan: "PK",
};

export const PLACE_COUNTRY: { name: string; country: string; isCity: boolean }[] = [
  ...US_STATES.map((name) => ({ name, country: "US", isCity: false })),
  ...US_CITIES.map((name) => ({ name, country: "US", isCity: true })),
  ...UAE_PLACES.map((name) => ({ name, country: "AE", isCity: !["uae", "u.a.e", "united arab emirates", "emirates"].includes(name) })),
  ...UK_PLACES.map((name) => ({ name, country: "GB", isCity: !["yorkshire", "greater london", "west midlands", "greater manchester"].includes(name) })),
  ...Object.entries(GCC_PLACES).flatMap(([country, names]) => names.map((name) => ({ name, country, isCity: true }))),
];

/** "UAE" / "United States" / "ae" → ISO-2, or null. */
export function toCountryCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (/^[A-Za-z]{2}$/.test(value)) {
    const code = value.toUpperCase();
    return code === "UK" ? "GB" : code;
  }
  return COUNTRY_NAMES[value.toLowerCase()] ?? null;
}
