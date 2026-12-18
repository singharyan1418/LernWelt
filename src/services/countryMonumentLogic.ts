export type CountryMonumentKey =
  | 'germany'
  | 'india'
  | 'usa'
  | 'uk'
  | 'france'
  | 'italy'
  | 'spain'
  | 'japan'
  | 'china'
  | 'portugal'
  | 'egypt'
  | 'brazil'
  | 'australia'
  | 'south-korea'
  | 'canada'
  | 'greece'
  | 'switzerland'
  | 'turkey'
  | 'mexico'
  | 'uae'
  | 'thailand'
  | 'netherlands'
  | 'russia'
  | 'austria'
  | 'singapore'
  | 'peru'
  | 'custom'
  | 'global';

export interface CountryMonumentMeta {
  key: CountryMonumentKey;
  countryLabel: string;
  monumentName: string;
  alt: string;
}

export const SUPPORTED_COUNTRY_OPTIONS: ReadonlyArray<string> = [
  'Germany',
  'India',
  'United States',
  'United Kingdom',
  'France',
  'Italy',
  'Spain',
  'Japan',
  'China',
  'Portugal',
  'Brazil',
  'Egypt',
  'Australia',
  'South Korea',
  'Canada',
  'Greece',
  'Switzerland',
  'Turkey',
  'Mexico',
  'United Arab Emirates',
  'Netherlands',
  'Thailand'
];

const COUNTRY_MONUMENT_META_MAP: Record<Exclude<CountryMonumentKey, 'custom'>, CountryMonumentMeta> = {
  germany: {
    key: 'germany',
    countryLabel: 'Germany',
    monumentName: 'Neuschwanstein Castle, Cologne Cathedral, Brandenburg Gate & Fernsehturm',
    alt: 'Panoramic collage of German monuments including Neuschwanstein Castle, Cologne Cathedral, Brandenburg Gate, Berlin TV Tower, and Reichstag reflected at sunset'
  },
  india: {
    key: 'india',
    countryLabel: 'India',
    monumentName: 'Qutub Minar, Red Fort, Taj Mahal & India Gate',
    alt: 'Iconic monuments of India including Qutub Minar, Red Fort, Taj Mahal, and India Gate reflected at sunset'
  },
  usa: {
    key: 'usa',
    countryLabel: 'United States',
    monumentName: 'Golden Gate Bridge, Statue of Liberty, US Capitol, Washington Monument & Lincoln Memorial',
    alt: 'Panoramic collage of United States monuments including Golden Gate Bridge, Statue of Liberty, US Capitol, Washington Monument, and Lincoln Memorial at sunset'
  },
  uk: {
    key: 'uk',
    countryLabel: 'United Kingdom',
    monumentName: 'Stonehenge, Tower Bridge, Big Ben, Westminster, St Paul’s & London Eye',
    alt: 'Panoramic collage of United Kingdom monuments including Stonehenge, Tower Bridge, Big Ben, Westminster, St Paul’s Cathedral, and London Eye at sunset'
  },
  france: {
    key: 'france',
    countryLabel: 'France',
    monumentName: 'Mont-Saint-Michel, Louvre Pyramid, Eiffel Tower, Arc de Triomphe & Notre-Dame',
    alt: 'Panoramic collage of French monuments including Mont-Saint-Michel, Louvre Pyramid, Eiffel Tower, Arc de Triomphe, and Notre-Dame Cathedral at sunset'
  },
  italy: {
    key: 'italy',
    countryLabel: 'Italy',
    monumentName: 'Leaning Tower of Pisa, St. Peter’s Basilica, Colosseum, Florence Duomo & Rialto Bridge',
    alt: 'Panoramic collage of Italian monuments including Leaning Tower of Pisa, St. Peter’s Basilica, Roman Colosseum, Florence Duomo, and Venice Rialto Bridge at sunset'
  },
  spain: {
    key: 'spain',
    countryLabel: 'Spain',
    monumentName: 'Sagrada Família, Alhambra Palace, Aqueduct of Segovia & Plaza de España',
    alt: 'Panoramic collage of Spanish monuments including Sagrada Família, Alhambra Palace, Aqueduct of Segovia, and Plaza de España at sunset'
  },
  japan: {
    key: 'japan',
    countryLabel: 'Japan',
    monumentName: 'Kinkaku-ji Golden Pavilion, Chureito Pagoda, Mount Fuji, Torii Gate & Himeji Castle',
    alt: 'Panoramic collage of Japanese monuments including Kinkaku-ji Golden Pavilion, Chureito Pagoda, Mount Fuji, Torii Gate, and Himeji Castle reflected at sunset'
  },
  china: {
    key: 'china',
    countryLabel: 'China',
    monumentName: 'Great Wall of China, Temple of Heaven, Forbidden City & Oriental Pearl Tower',
    alt: 'Panoramic collage of Chinese monuments including Great Wall of China, Temple of Heaven, Forbidden City, and Oriental Pearl Tower at sunset'
  },
  portugal: {
    key: 'portugal',
    countryLabel: 'Portugal',
    monumentName: 'Belém Tower, Pena Palace, Dom Luís I Bridge & Jerónimos Monastery',
    alt: 'Panoramic collage of Portuguese monuments including Belém Tower, Pena Palace, Dom Luís I Bridge, and Jerónimos Monastery at sunset'
  },
  egypt: {
    key: 'egypt',
    countryLabel: 'Egypt',
    monumentName: 'Great Pyramids of Giza, Great Sphinx, Karnak Temple & Cairo Tower',
    alt: 'Panoramic collage of Egyptian monuments including Great Pyramids of Giza, Great Sphinx, Karnak Temple, and Cairo Tower at sunset'
  },
  brazil: {
    key: 'brazil',
    countryLabel: 'Brazil',
    monumentName: 'Christ the Redeemer, Sugarloaf Mountain, Cathedral of Brasília & Octávio Frias Bridge',
    alt: 'Panoramic collage of Brazilian monuments including Christ the Redeemer, Sugarloaf Mountain, Cathedral of Brasília, and Octávio Frias Bridge at sunset'
  },
  australia: {
    key: 'australia',
    countryLabel: 'Australia',
    monumentName: 'Sydney Opera House, Sydney Harbour Bridge, Uluru & Royal Exhibition Building',
    alt: 'Panoramic collage of Australian monuments including Sydney Opera House, Sydney Harbour Bridge, Uluru, and Royal Exhibition Building at sunset'
  },
  'south-korea': {
    key: 'south-korea',
    countryLabel: 'South Korea',
    monumentName: 'Gyeongbokgung Palace, N Seoul Tower, Sungnyemun Gate & Lotte World Tower',
    alt: 'Panoramic collage of South Korean monuments including Gyeongbokgung Palace, N Seoul Tower, Sungnyemun Gate, and Lotte World Tower at sunset'
  },
  canada: {
    key: 'canada',
    countryLabel: 'Canada',
    monumentName: 'CN Tower, Château Frontenac, Parliament Hill & Banff Peaks',
    alt: 'Panoramic collage of Canadian monuments including CN Tower, Château Frontenac, Parliament Hill, and Banff Peaks at sunset'
  },
  greece: {
    key: 'greece',
    countryLabel: 'Greece',
    monumentName: 'Parthenon Acropolis, Temple of Olympian Zeus, Santorini Domes & White Tower',
    alt: 'Panoramic collage of Greek monuments including Parthenon Acropolis, Temple of Olympian Zeus, Santorini Domes, and White Tower at sunset'
  },
  switzerland: {
    key: 'switzerland',
    countryLabel: 'Switzerland',
    monumentName: 'Matterhorn, Chillon Castle, Chapel Bridge & Federal Palace',
    alt: 'Panoramic collage of Swiss monuments including Matterhorn, Chillon Castle, Chapel Bridge, and Federal Palace at sunset'
  },
  turkey: {
    key: 'turkey',
    countryLabel: 'Turkey',
    monumentName: 'Hagia Sophia, Blue Mosque, Galata Tower & Bosphorus Bridge',
    alt: 'Panoramic collage of Turkish monuments including Hagia Sophia, Blue Mosque, Galata Tower, and Bosphorus Bridge at sunset'
  },
  mexico: {
    key: 'mexico',
    countryLabel: 'Mexico',
    monumentName: 'Chichén Itzá, Angel of Independence, Palacio de Bellas Artes & Teotihuacán',
    alt: 'Panoramic collage of Mexican monuments including Chichén Itzá, Angel of Independence, Palacio de Bellas Artes, and Teotihuacán at sunset'
  },
  uae: {
    key: 'uae',
    countryLabel: 'United Arab Emirates',
    monumentName: 'Burj Khalifa, Sheikh Zayed Mosque, Burj Al Arab & Museum of the Future',
    alt: 'Panoramic collage of United Arab Emirates monuments including Burj Khalifa, Sheikh Zayed Mosque, Burj Al Arab, and Museum of the Future at sunset'
  },
  thailand: {
    key: 'thailand',
    countryLabel: 'Thailand',
    monumentName: 'Wat Arun, Grand Palace, Wat Phra Kaew & Rama VIII Bridge',
    alt: 'Panoramic collage of Thai monuments including Wat Arun, Grand Palace, Wat Phra Kaew, and Rama VIII Bridge at sunset'
  },
  netherlands: {
    key: 'netherlands',
    countryLabel: 'Netherlands',
    monumentName: 'Kinderdijk Windmills, Rijksmuseum, Royal Palace Amsterdam & Erasmus Bridge',
    alt: 'Panoramic collage of Dutch monuments including Kinderdijk Windmills, Rijksmuseum, Royal Palace Amsterdam, and Erasmus Bridge at sunset'
  },
  russia: {
    key: 'russia',
    countryLabel: 'Russia',
    monumentName: "St. Basil's Cathedral, Moscow Kremlin, Winter Palace & Lakhta Center",
    alt: "Panoramic collage of Russian monuments including St. Basil's Cathedral, Moscow Kremlin, Winter Palace, and Lakhta Center at sunset"
  },
  austria: {
    key: 'austria',
    countryLabel: 'Austria',
    monumentName: "Schönbrunn Palace, St. Stephen's Cathedral, Belvedere & Alps",
    alt: "Panoramic collage of Austrian monuments including Schönbrunn Palace, St. Stephen's Cathedral, Belvedere, and the Alps at sunset"
  },
  singapore: {
    key: 'singapore',
    countryLabel: 'Singapore',
    monumentName: 'Marina Bay Sands, Merlion, Supertree Grove & Helix Bridge',
    alt: 'Panoramic collage of Singapore monuments including Marina Bay Sands, Merlion, Supertree Grove, and Helix Bridge at sunset'
  },
  peru: {
    key: 'peru',
    countryLabel: 'Peru',
    monumentName: 'Machu Picchu, Lima Cathedral, Andes Peaks & Plaza Mayor',
    alt: 'Panoramic collage of Peruvian monuments including Machu Picchu, Lima Cathedral, Andes Peaks, and Plaza Mayor at sunset'
  },
  global: {
    key: 'global',
    countryLabel: 'Global',
    monumentName: 'Qutub Minar, Red Fort, Taj Mahal & India Gate',
    alt: 'Iconic monuments including Qutub Minar, Red Fort, Taj Mahal, and India Gate reflected at sunset'
  }
};

const COUNTRY_ALIAS_TO_KEY: Array<{ key: Exclude<CountryMonumentKey, 'custom' | 'global'>; patterns: RegExp[] }> = [
  {
    key: 'germany',
    patterns: [/^(de|deu|germany|deutschland|allemagne|alemania|germania|berlin|munich|münchen|frankfurt|hamburg)$/i]
  },
  {
    key: 'india',
    patterns: [/^(in|ind|india|bharat|hindustan|indien|inde|agra|delhi|new delhi|mumbai|bangalore|bengaluru|jaipur)$/i]
  },
  {
    key: 'usa',
    patterns: [
      /^(us|usa|u\.s\.|u\.s\.a\.|united states|united states of america|america|estados unidos|vereinigte staaten|new york|nyc|california|los angeles|washington)$/i
    ]
  },
  {
    key: 'uk',
    patterns: [
      /^(uk|u\.k\.|gb|gbr|united kingdom|great britain|britain|england|scotland|wales|großbritannien|reino unido|london)$/i
    ]
  },
  {
    key: 'france',
    patterns: [/^(fr|fra|france|frankreich|francia|paris|lyon|marseille)$/i]
  },
  {
    key: 'italy',
    patterns: [/^(it|ita|italy|italia|italien|rome|roma|milan|milano|venice|florence)$/i]
  },
  {
    key: 'spain',
    patterns: [/^(es|esp|spain|españa|espana|spanien|espagne|madrid|barcelona|seville|sevilla)$/i]
  },
  {
    key: 'japan',
    patterns: [/^(jp|jpn|japan|nippon|nihon|japon|japón|tokyo|kyoto|osaka)$/i]
  },
  {
    key: 'china',
    patterns: [/^(cn|chn|china|prc|people's republic of china|shanghai|beijing|taiwan|taipei|hong kong)$/i]
  },
  {
    key: 'portugal',
    patterns: [/^(pt|prt|portugal|lisbon|lisboa|porto)$/i]
  },
  {
    key: 'egypt',
    patterns: [/^(eg|egy|egypt|ägypten|egipto|égypte|cairo|giza)$/i]
  },
  {
    key: 'brazil',
    patterns: [/^(br|bra|brazil|brasil|brasilien|rio|rio de janeiro|sao paulo|são paulo)$/i]
  },
  {
    key: 'australia',
    patterns: [/^(au|aus|australia|australien|sydney|melbourne|brisbane)$/i]
  },
  {
    key: 'south-korea',
    patterns: [/^(kr|kor|south korea|korea|republic of korea|südkorea|corea del sur|seoul|busan)$/i]
  },
  {
    key: 'canada',
    patterns: [/^(ca|can|canada|kanada|toronto|vancouver|montreal|ottawa|quebec)$/i]
  },
  {
    key: 'greece',
    patterns: [/^(gr|grc|greece|hellas|griechenland|grecia|athens|santorini)$/i]
  },
  {
    key: 'switzerland',
    patterns: [/^(ch|che|switzerland|schweiz|suisse|svizzera|zurich|zürich|geneva|bern)$/i]
  },
  {
    key: 'turkey',
    patterns: [/^(tr|tur|turkey|türkiye|turkiye|türkei|istanbul|ankara)$/i]
  },
  {
    key: 'mexico',
    patterns: [/^(mx|mex|mexico|méxico|mexiko|mexico city|cancun)$/i]
  },
  {
    key: 'uae',
    patterns: [/^(ae|are|uae|u\.a\.e\.|united arab emirates|emirates|dubai|abu dhabi)$/i]
  },
  {
    key: 'thailand',
    patterns: [/^(th|tha|thailand|bangkok|chiang mai|phuket)$/i]
  },
  {
    key: 'netherlands',
    patterns: [/^(nl|nld|netherlands|holland|nederland|amsterdam|rotterdam)$/i]
  },
  {
    key: 'russia',
    patterns: [/^(ru|rus|russia|russland|moscow|saint petersburg)$/i]
  },
  {
    key: 'austria',
    patterns: [/^(at|aut|austria|österreich|osterreich|vienna|wien|salzburg)$/i]
  },
  {
    key: 'singapore',
    patterns: [/^(sg|sgp|singapore|singapur)$/i]
  },
  {
    key: 'peru',
    patterns: [/^(pe|per|peru|perú|lima|cusco|machu picchu)$/i]
  }
];

export function resolveCountryMonumentKey(country?: string | null): CountryMonumentKey {
  const normalized = (country || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!normalized || normalized.toLowerCase() === 'global') {
    return 'global';
  }

  for (const entry of COUNTRY_ALIAS_TO_KEY) {
    if (entry.patterns.some((re) => re.test(normalized))) {
      return entry.key;
    }
  }

  const lower = normalized.toLowerCase();
  if (lower.includes('german') || lower.includes('deutsch')) return 'germany';
  if (lower.includes('india') || lower.includes('bharat')) return 'india';
  if (lower.includes('united states') || lower.includes('america')) return 'usa';
  if (lower.includes('united kingdom') || lower.includes('britain') || lower.includes('england')) return 'uk';
  if (lower.includes('franc')) return 'france';
  if (lower.includes('ital')) return 'italy';
  if (lower.includes('spain') || lower.includes('españ') || lower.includes('spani')) return 'spain';
  if (lower.includes('japan')) return 'japan';
  if (lower.includes('chin')) return 'china';
  if (lower.includes('portug')) return 'portugal';
  if (lower.includes('egypt') || lower.includes('ägypt')) return 'egypt';
  if (lower.includes('brazil') || lower.includes('brasil')) return 'brazil';
  if (lower.includes('austral')) return 'australia';
  if (lower.includes('korea')) return 'south-korea';
  if (lower.includes('canad')) return 'canada';
  if (lower.includes('greec') || lower.includes('hellas')) return 'greece';
  if (lower.includes('switz') || lower.includes('schweiz')) return 'switzerland';
  if (lower.includes('turk') || lower.includes('türk')) return 'turkey';
  if (lower.includes('mexic')) return 'mexico';
  if (lower.includes('emirates') || lower.includes('dubai')) return 'uae';
  if (lower.includes('thail')) return 'thailand';
  if (lower.includes('netherl') || lower.includes('holland')) return 'netherlands';
  if (lower.includes('russi')) return 'russia';
  if (lower.includes('austri') || lower.includes('öster')) return 'austria';
  if (lower.includes('singap')) return 'singapore';
  if (lower.includes('peru')) return 'peru';

  return 'custom';
}

export function resolveCountryMonumentMeta(country?: string | null): CountryMonumentMeta {
  const normalized = (country || '')
    .trim()
    .replace(/\s+/g, ' ');
  const key = resolveCountryMonumentKey(normalized);

  if (key === 'custom') {
    const label = normalized || 'Global';
    return {
      key: 'custom',
      countryLabel: label,
      monumentName: `${label} Iconic Monuments & Heritage Skyline`,
      alt: `Panoramic collage of iconic monuments in ${label} reflected at sunset`
    };
  }

  return COUNTRY_MONUMENT_META_MAP[key];
}
