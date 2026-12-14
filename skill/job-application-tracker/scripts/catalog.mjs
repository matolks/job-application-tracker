// Copied from core/catalog.js by scripts/build-skill.mjs. Edit that file instead.
// Lists of known locations and common job titles, and the rules for writing a
// location the same way every time ("City, ST" in the US, "City, Country"
// elsewhere, or "Remote"). The desktop app and the skill both use this file,
// so the same place is always spelled the same and groups together.
// The skill carries its own copy (scripts/catalog.mjs). Make changes here,
// then run `npm run build:skill` to update that copy.

export const REMOTE = "Remote";

export const US_STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

// Large US cities plus the smaller places where a lot of tech jobs are.
const US_CITIES = `
AL: Birmingham, Huntsville, Montgomery, Mobile
AK: Anchorage
AZ: Phoenix, Tucson, Mesa, Chandler, Scottsdale, Tempe, Gilbert, Glendale
AR: Little Rock, Fayetteville, Bentonville
CA: Los Angeles, San Diego, San Jose, San Francisco, Fresno, Sacramento, Long Beach, Oakland, Bakersfield, Anaheim, Irvine, Santa Ana, Riverside, Berkeley, Palo Alto, Mountain View, Sunnyvale, Santa Clara, Cupertino, Menlo Park, Redwood City, San Mateo, Fremont, Milpitas, South San Francisco, Pasadena, Burbank, Santa Monica, Culver City, El Segundo, Torrance, Carlsbad, Santa Barbara, Emeryville, Pleasanton, San Ramon, Walnut Creek, Los Gatos
CO: Denver, Colorado Springs, Aurora, Boulder, Fort Collins, Broomfield, Louisville
CT: Hartford, New Haven, Stamford, Bridgeport, Norwalk
DE: Wilmington, Dover
DC: Washington
FL: Jacksonville, Miami, Tampa, Orlando, St. Petersburg, Fort Lauderdale, Tallahassee, Boca Raton, West Palm Beach, Gainesville, Melbourne
GA: Atlanta, Alpharetta, Savannah, Augusta, Columbus
HI: Honolulu
ID: Boise
IL: Chicago, Aurora, Naperville, Evanston, Champaign, Springfield, Schaumburg
IN: Indianapolis, Fort Wayne, Evansville, South Bend, Carmel, Bloomington, West Lafayette
IA: Des Moines, Cedar Rapids, Iowa City, Ames
KS: Wichita, Overland Park, Kansas City, Lawrence
KY: Louisville, Lexington
LA: New Orleans, Baton Rouge, Shreveport
ME: Portland
MD: Baltimore, Columbia, Bethesda, Rockville, Gaithersburg, Annapolis, Laurel
MA: Boston, Cambridge, Somerville, Worcester, Springfield, Waltham, Burlington, Lexington, Woburn, Bedford, Framingham, Lowell, Marlborough, Andover
MI: Detroit, Ann Arbor, Grand Rapids, Lansing, Troy, Dearborn, Southfield
MN: Minneapolis, St. Paul, Rochester, Bloomington, Eden Prairie
MS: Jackson
MO: Kansas City, St. Louis, Springfield, Columbia
MT: Bozeman, Missoula, Billings
NE: Omaha, Lincoln
NV: Las Vegas, Henderson, Reno
NH: Manchester, Nashua, Portsmouth
NJ: Newark, Jersey City, Princeton, Hoboken, Trenton, Edison, Morristown, Parsippany
NM: Albuquerque, Santa Fe, Los Alamos
NY: New York, Brooklyn, Buffalo, Rochester, Syracuse, Albany, Ithaca, White Plains, Long Island City, Yonkers
NC: Charlotte, Raleigh, Durham, Greensboro, Cary, Chapel Hill, Winston-Salem, Research Triangle Park, Morrisville, Asheville
ND: Fargo
OH: Columbus, Cleveland, Cincinnati, Toledo, Akron, Dayton, Dublin
OK: Oklahoma City, Tulsa
OR: Portland, Beaverton, Hillsboro, Eugene, Salem, Bend
PA: Philadelphia, Pittsburgh, Allentown, Harrisburg, State College, King of Prussia, Malvern, Erie, Lancaster, Bethlehem, Conshohocken, Wayne
RI: Providence
SC: Charleston, Columbia, Greenville
SD: Sioux Falls
TN: Nashville, Memphis, Knoxville, Chattanooga, Franklin
TX: Houston, San Antonio, Dallas, Austin, Fort Worth, El Paso, Arlington, Plano, Irving, Frisco, Richardson, Round Rock, College Station, The Woodlands, Addison
UT: Salt Lake City, Provo, Lehi, Draper, Ogden, Orem, South Jordan
VT: Burlington
VA: Arlington, Alexandria, Richmond, Virginia Beach, Norfolk, Reston, McLean, Herndon, Tysons, Chantilly, Fairfax, Charlottesville, Blacksburg
WA: Seattle, Bellevue, Redmond, Kirkland, Tacoma, Spokane, Bothell, Everett, Vancouver
WV: Charleston, Morgantown
WI: Milwaukee, Madison, Green Bay
WY: Cheyenne
`;

const WORLD_CITIES = `
Canada: Toronto, Vancouver, Montreal, Ottawa, Calgary, Edmonton, Waterloo, Kitchener, Quebec City, Halifax, Victoria, Winnipeg
Mexico: Mexico City, Guadalajara, Monterrey
Brazil: São Paulo, Rio de Janeiro
Argentina: Buenos Aires
Colombia: Bogotá, Medellín
Chile: Santiago
United Kingdom: London, Manchester, Edinburgh, Cambridge, Oxford, Bristol, Glasgow, Birmingham, Leeds, Belfast
Ireland: Dublin, Cork
France: Paris, Lyon, Toulouse
Germany: Berlin, Munich, Hamburg, Frankfurt, Cologne, Stuttgart
Netherlands: Amsterdam, Rotterdam, Eindhoven, The Hague, Utrecht
Belgium: Brussels
Switzerland: Zurich, Geneva, Lausanne, Basel
Austria: Vienna
Spain: Madrid, Barcelona
Portugal: Lisbon, Porto
Italy: Milan, Rome
Sweden: Stockholm, Gothenburg
Norway: Oslo
Denmark: Copenhagen
Finland: Helsinki
Poland: Warsaw, Kraków
Czechia: Prague
Estonia: Tallinn
Israel: Tel Aviv, Haifa
United Arab Emirates: Dubai, Abu Dhabi
India: Bengaluru, Hyderabad, Pune, Chennai, Mumbai, New Delhi, Gurugram, Noida
Singapore: Singapore
Japan: Tokyo, Osaka
South Korea: Seoul
China: Shanghai, Beijing, Shenzhen
Hong Kong: Hong Kong
Taiwan: Taipei
Australia: Sydney, Melbourne, Brisbane, Perth, Canberra
New Zealand: Auckland, Wellington
`;

function parseCities(block, format) {
  const out = [];
  for (const line of block.trim().split("\n")) {
    const [region, cities] = line.split(/:\s*/);
    for (const city of cities.split(",").map((c) => c.trim()).filter(Boolean)) {
      out.push(format(city, region));
    }
  }
  return out;
}

export const LOCATIONS = [
  REMOTE,
  ...parseCities(US_CITIES, (city, st) => `${city}, ${st}`),
  ...parseCities(WORLD_CITIES, (city, country) =>
    city === country ? city : `${city}, ${country}`,
  ),
];

export const JOB_TITLES = [
  "Software Engineer",
  "Software Engineer I",
  "Software Engineer II",
  "Senior Software Engineer",
  "Staff Software Engineer",
  "Associate Software Engineer",
  "Junior Software Engineer",
  "Software Developer",
  "Software Engineering Intern",
  "New Grad Software Engineer",
  "Backend Engineer",
  "Frontend Engineer",
  "Full Stack Engineer",
  "Mobile Engineer",
  "iOS Engineer",
  "Android Engineer",
  "Embedded Software Engineer",
  "Firmware Engineer",
  "Systems Software Engineer",
  "Systems Engineer",
  "Infrastructure Engineer",
  "Platform Engineer",
  "Site Reliability Engineer",
  "DevOps Engineer",
  "Cloud Engineer",
  "Security Engineer",
  "Network Engineer",
  "Hardware Engineer",
  "Electrical Engineer",
  "Computer Engineer",
  "FPGA Engineer",
  "ASIC Design Engineer",
  "Verification Engineer",
  "Robotics Engineer",
  "Controls Engineer",
  "Test Engineer",
  "QA Engineer",
  "Software Development Engineer in Test",
  "Machine Learning Engineer",
  "Applied AI Engineer",
  "AI Engineer",
  "Research Engineer",
  "Applied Scientist",
  "Research Scientist",
  "Data Scientist",
  "Data Engineer",
  "Data Analyst",
  "Analytics Engineer",
  "ML Platform Engineer",
  "Computer Vision Engineer",
  "Compiler Engineer",
  "Graphics Engineer",
  "Game Developer",
  "Solutions Engineer",
  "Sales Engineer",
  "Forward Deployed Engineer",
  "Technical Support Engineer",
  "Developer Advocate",
  "Product Engineer",
  "Engineering Manager",
  "Product Manager",
  "Technical Program Manager",
  "Product Designer",
  "UX Designer",
  "Business Analyst",
  "IT Specialist",
];

const STATE_BY_NAME = Object.fromEntries(
  Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr]),
);

const ALIASES = {
  nyc: "New York, NY",
  "new york city": "New York, NY",
  manhattan: "New York, NY",
  sf: "San Francisco, CA",
  "san fran": "San Francisco, CA",
  "bay area": "San Francisco, CA",
  "sf bay area": "San Francisco, CA",
  "san francisco bay area": "San Francisco, CA",
  la: "Los Angeles, CA",
  "washington dc": "Washington, DC",
  "washington d.c.": "Washington, DC",
  dc: "Washington, DC",
  bangalore: "Bengaluru, India",
  gurgaon: "Gurugram, India",
  delhi: "New Delhi, India",
  "tel aviv-yafo": "Tel Aviv, Israel",
  rtp: "Research Triangle Park, NC",
};

const COUNTRY_ALIASES = {
  uk: "United Kingdom",
  england: "United Kingdom",
  scotland: "United Kingdom",
  "great britain": "United Kingdom",
  uae: "United Arab Emirates",
  "the netherlands": "Netherlands",
  holland: "Netherlands",
  "czech republic": "Czechia",
  korea: "South Korea",
  "republic of korea": "South Korea",
};

// Local spellings of places that are listed under their English names.
const CITY_ALIASES = {
  munchen: "Munich",
  muenchen: "Munich",
  koln: "Cologne",
  "frankfurt am main": "Frankfurt",
  wien: "Vienna",
  "den haag": "The Hague",
  lisboa: "Lisbon",
  praha: "Prague",
  warszawa: "Warsaw",
  "ciudad de mexico": "Mexico City",
  "sao paulo": "São Paulo",
};

// Countries in the list, by lowercase name, for spelling custom places.
const COUNTRIES = new Map(
  WORLD_CITIES.trim()
    .split("\n")
    .map((line) => line.split(":")[0].trim())
    .map((country) => [country.toLowerCase(), country]),
);

const REMOTE_PATTERN = /^(fully\s+)?(remote|anywhere|work from home|wfh)\b/i;
// "Hybrid - Boston, MA" or "On-site (Austin, TX)" is filed under the city.
const ARRANGEMENT_PREFIX = /^(hybrid|on[- ]?site|in[- ]office)\b[\s:\-–—(]*/i;

function key(value) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const BY_KEY = new Map(LOCATIONS.map((loc) => [key(loc), loc]));
// "Boston" alone finds "Boston, MA", but only when the name is unique.
const BY_CITY = new Map();
for (const loc of LOCATIONS) {
  const city = key(loc.split(",")[0]);
  BY_CITY.set(city, BY_CITY.has(city) ? null : loc);
}

function titleCase(value) {
  return value
    .split(/(\s+|-)/)
    .map((part) => (/^[a-z]/.test(part) ? part[0].toUpperCase() + part.slice(1) : part))
    .join("");
}

// Turn whatever was typed into the standard form. Returns the location and
// whether it's one of the known places (custom: false) or kept as typed.
export function normalizeLocation(input) {
  const raw = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
  if (!raw) return { location: "", custom: false };
  if (REMOTE_PATTERN.test(raw)) return { location: REMOTE, custom: false };
  if (ARRANGEMENT_PREFIX.test(raw)) {
    const rest = raw.replace(ARRANGEMENT_PREFIX, "").replace(/\)\s*$/, "").trim();
    if (rest) return normalizeLocation(rest);
  }

  const k = key(raw);
  if (BY_KEY.has(k)) return { location: BY_KEY.get(k), custom: false };
  if (ALIASES[k]) return { location: ALIASES[k], custom: false };

  // "Boston MA", "Boston, Massachusetts", "Austin, TX, USA", "Seattle, WA 98101"
  const parts = raw
    .replace(/\b\d{5}(-\d{4})?\b/g, "")
    .split(/,\s*|\s+(?=[A-Za-z]{2}$)/)
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((p) => !/^(usa?|united states( of america)?)$/i.test(p));
  if (parts.length >= 2) {
    const city = CITY_ALIASES[key(parts[0])] ?? parts[0];
    const region = COUNTRY_ALIASES[parts[1].toLowerCase()] ?? parts[1];
    const abbr = US_STATES[region.toUpperCase()]
      ? region.toUpperCase()
      : STATE_BY_NAME[region.toLowerCase()];
    const candidate = abbr ? `${city}, ${abbr}` : `${city}, ${region}`;
    if (BY_KEY.has(key(candidate))) return { location: BY_KEY.get(key(candidate)), custom: false };
    if (abbr) return { location: `${titleCase(city)}, ${abbr}`, custom: true };
    const country = COUNTRIES.get(region.toLowerCase());
    if (country && parts.length === 2) {
      return { location: `${titleCase(city)}, ${country}`, custom: true };
    }
  }
  if (parts.length === 1) {
    const byCity = BY_CITY.get(key(CITY_ALIASES[key(parts[0])] ?? parts[0]));
    if (byCity) return { location: byCity, custom: false };
  }
  return { location: titleCase(raw), custom: true };
}

export function isKnownLocation(value) {
  return typeof value === "string" && BY_KEY.get(key(value)) === value;
}

// Where a job was found. Kept short so "how did I find this" can be counted
// later, like which sources actually get replies. Anything else is kept as
// typed.
export const SOURCES = [
  "LinkedIn",
  "Handshake",
  "Indeed",
  "Company site",
  "Referral",
  "Career fair",
  "Recruiter",
  "Glassdoor",
  "Wellfound",
  "ZipRecruiter",
  "Job board",
  "Other",
];

const SOURCE_ALIASES = {
  "linked in": "LinkedIn",
  li: "LinkedIn",
  "company website": "Company site",
  "company careers page": "Company site",
  "careers page": "Company site",
  "careers site": "Company site",
  website: "Company site",
  "employee referral": "Referral",
  referred: "Referral",
  "job fair": "Career fair",
  "career expo": "Career fair",
  "recruiter reached out": "Recruiter",
  "angellist": "Wellfound",
  "angel list": "Wellfound",
  "zip recruiter": "ZipRecruiter",
};

// "linkedin" and "LinkedIn " become "LinkedIn"; anything unknown is kept as
// typed, just trimmed.
export function normalizeSource(input) {
  const text = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
  if (!text) return "";
  const key = text.toLowerCase();
  const known = SOURCES.find((s) => s.toLowerCase() === key);
  return known ?? SOURCE_ALIASES[key] ?? text;
}

// How the user knows someone in their networking list. Anything else is
// kept as typed, like sources.
export const RELATIONSHIPS = [
  "Referral",
  "Recruiter",
  "Hiring manager",
  "Interviewer",
  "Alum",
  "Classmate",
  "Professor",
  "Coworker",
  "Mentor",
  "Friend",
  "Family",
  "Other",
];

const RELATIONSHIP_ALIASES = {
  referrer: "Referral",
  "referred me": "Referral",
  "talent acquisition": "Recruiter",
  "hiring mgr": "Hiring manager",
  manager: "Hiring manager",
  alumni: "Alum",
  alumnus: "Alum",
  alumna: "Alum",
  "former coworker": "Coworker",
  colleague: "Coworker",
  teacher: "Professor",
};

export function normalizeRelationship(input) {
  const text = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
  if (!text) return "";
  const key = text.toLowerCase();
  const known = RELATIONSHIPS.find((r) => r.toLowerCase() === key);
  return known ?? RELATIONSHIP_ALIASES[key] ?? text;
}

// "linkedin.com/in/jo", "https://www.linkedin.com/in/jo/" and plain "jo" all
// become a full profile link. Anything else that looks like a link is kept.
export function normalizeLinkedIn(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return "";
  if (/linkedin\.com/i.test(value)) {
    return (/^https?:\/\//i.test(value) ? value : `https://${value}`).replace(/\/+$/, "");
  }
  if (/^[\w-]{2,100}$/.test(value)) return `https://www.linkedin.com/in/${value}`;
  return value;
}

// Dates kept on each job, besides interview dates:
//   dateAdded   when it went into the tracker
//   datePosted  when the company posted it, if known
//   dateApplied when you applied (for an older Saved job, the day it was added)
//   deadline    the last day to apply, if the posting gives one
//   statusDate  when its status last changed
// Jobs you don't want go to "Not interested" instead of being deleted, so
// the job search still knows about them and never adds them again.
// previousStatus remembers where the job was, so it can be restored, and
// notInterestedReason is an optional note on why.
export const NOT_INTERESTED = "Not interested";

// Where a Not interested job goes back to.
export function restoredStatus(app) {
  return app.previousStatus || "Saved";
}

// Call this when a job's status changes: statusDate moves to today, and a
// Saved job moving on (you applied) gets today as dateApplied, unless the
// same change set dateApplied (pass dateAppliedSet when it set the same day).
// Moving to Not interested remembers the old status; moving out clears it.
export function withDateChanges(before, after, today, { dateAppliedSet = false } = {}) {
  if (!before || before.status === after.status) return after;
  const next = { ...after, statusDate: today };
  if (after.status === NOT_INTERESTED) {
    next.previousStatus = before.status;
    next.notInterestedReason = after.notInterestedReason ?? "";
  } else {
    delete next.previousStatus;
    delete next.notInterestedReason;
  }
  const wasSaved =
    before.status === "Saved" || (before.status === NOT_INTERESTED && restoredStatus(before) === "Saved");
  const applied = after.status !== "Saved" && after.status !== NOT_INTERESTED;
  const keepApplied = dateAppliedSet || after.dateApplied !== before.dateApplied;
  if (wasSaved && applied && !keepApplied) next.dateApplied = today;
  return next;
}
