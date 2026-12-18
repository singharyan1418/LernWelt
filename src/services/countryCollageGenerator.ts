export type MonumentShapeKind =
  | 'sagrada'
  | 'palace'
  | 'aqueduct'
  | 'tower'
  | 'pagoda'
  | 'greatWall'
  | 'dome'
  | 'pyramid'
  | 'sphinx'
  | 'templeColumns'
  | 'bridge'
  | 'statue'
  | 'operaSails'
  | 'mountain'
  | 'castle'
  | 'gate'
  | 'windmill'
  | 'onionDomes'
  | 'minaretDome';

export interface CountryMonumentSpec {
  key: string;
  countryLabel: string;
  monuments: string[];
  shapes: MonumentShapeKind[];
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  stonePrimary: string;
  stoneAccent: string;
}

const COUNTRY_COLLAGE_SPECS: Record<string, CountryMonumentSpec> = {
  spain: {
    key: 'spain',
    countryLabel: 'Spain',
    monuments: ['Sagrada Família', 'Alhambra Palace', 'Aqueduct of Segovia', 'Plaza de España'],
    shapes: ['sagrada', 'palace', 'aqueduct', 'dome'],
    skyTop: '#1A56C9',
    skyMid: '#5878C2',
    skyHorizon: '#F69A52',
    stonePrimary: '#D9935F',
    stoneAccent: '#F8D49E'
  },
  china: {
    key: 'china',
    countryLabel: 'China',
    monuments: ['Great Wall of China', 'Temple of Heaven', 'Forbidden City', 'Oriental Pearl Tower'],
    shapes: ['greatWall', 'dome', 'pagoda', 'tower'],
    skyTop: '#194EA8',
    skyMid: '#4C6EB8',
    skyHorizon: '#F48C4E',
    stonePrimary: '#B8392E',
    stoneAccent: '#F7C96E'
  },
  portugal: {
    key: 'portugal',
    countryLabel: 'Portugal',
    monuments: ['Belém Tower', 'Pena Palace', 'Dom Luís I Bridge', 'Jerónimos Monastery'],
    shapes: ['castle', 'palace', 'bridge', 'dome'],
    skyTop: '#1B5BD4',
    skyMid: '#5584CC',
    skyHorizon: '#F9AD63',
    stonePrimary: '#DFB684',
    stoneAccent: '#F9E4C1'
  },
  egypt: {
    key: 'egypt',
    countryLabel: 'Egypt',
    monuments: ['Great Pyramids of Giza', 'Great Sphinx', 'Karnak Temple', 'Cairo Tower'],
    shapes: ['pyramid', 'sphinx', 'templeColumns', 'tower'],
    skyTop: '#1C4E9E',
    skyMid: '#9B6E7D',
    skyHorizon: '#F8A44E',
    stonePrimary: '#D4A15E',
    stoneAccent: '#FBE09F'
  },
  brazil: {
    key: 'brazil',
    countryLabel: 'Brazil',
    monuments: ['Christ the Redeemer', 'Sugarloaf Mountain', 'Cathedral of Brasília', 'Octávio Frias Bridge'],
    shapes: ['statue', 'mountain', 'dome', 'bridge'],
    skyTop: '#1962C9',
    skyMid: '#478FD2',
    skyHorizon: '#F6AA58',
    stonePrimary: '#E3DCD0',
    stoneAccent: '#FFE29D'
  },
  australia: {
    key: 'australia',
    countryLabel: 'Australia',
    monuments: ['Sydney Opera House', 'Sydney Harbour Bridge', 'Uluru', 'Royal Exhibition Building'],
    shapes: ['operaSails', 'bridge', 'mountain', 'dome'],
    skyTop: '#1A59C7',
    skyMid: '#4D82CA',
    skyHorizon: '#F79D59',
    stonePrimary: '#EFECE6',
    stoneAccent: '#FFD99E'
  },
  'south-korea': {
    key: 'south-korea',
    countryLabel: 'South Korea',
    monuments: ['Gyeongbokgung Palace', 'N Seoul Tower', 'Sungnyemun Gate', 'Lotte World Tower'],
    shapes: ['pagoda', 'tower', 'gate', 'sagrada'],
    skyTop: '#1D52BA',
    skyMid: '#586FB5',
    skyHorizon: '#F5935A',
    stonePrimary: '#C84E43',
    stoneAccent: '#F7D286'
  },
  canada: {
    key: 'canada',
    countryLabel: 'Canada',
    monuments: ['CN Tower', 'Château Frontenac', 'Parliament Hill', 'Banff Peaks'],
    shapes: ['tower', 'castle', 'dome', 'mountain'],
    skyTop: '#164EA8',
    skyMid: '#4973BD',
    skyHorizon: '#F49D61',
    stonePrimary: '#C7B8A5',
    stoneAccent: '#F7DFB9'
  },
  greece: {
    key: 'greece',
    countryLabel: 'Greece',
    monuments: ['Parthenon Acropolis', 'Temple of Olympian Zeus', 'Santorini Domes', 'White Tower'],
    shapes: ['templeColumns', 'gate', 'dome', 'castle'],
    skyTop: '#1859CC',
    skyMid: '#4E86D4',
    skyHorizon: '#F7AC66',
    stonePrimary: '#ECE5D8',
    stoneAccent: '#FFE8BE'
  },
  switzerland: {
    key: 'switzerland',
    countryLabel: 'Switzerland',
    monuments: ['Matterhorn', 'Chillon Castle', 'Chapel Bridge', 'Federal Palace'],
    shapes: ['mountain', 'castle', 'bridge', 'dome'],
    skyTop: '#174EB3',
    skyMid: '#4B78C4',
    skyHorizon: '#F6A566',
    stonePrimary: '#DED7CC',
    stoneAccent: '#FBE5BE'
  },
  turkey: {
    key: 'turkey',
    countryLabel: 'Turkey',
    monuments: ['Hagia Sophia', 'Blue Mosque', 'Galata Tower', 'Bosphorus Bridge'],
    shapes: ['minaretDome', 'dome', 'tower', 'bridge'],
    skyTop: '#1A4CA8',
    skyMid: '#6E6AA8',
    skyHorizon: '#F7924F',
    stonePrimary: '#E1C8A8',
    stoneAccent: '#FFE1A3'
  },
  mexico: {
    key: 'mexico',
    countryLabel: 'Mexico',
    monuments: ['Chichén Itzá', 'Angel of Independence', 'Palacio de Bellas Artes', 'Teotihuacán'],
    shapes: ['pyramid', 'statue', 'dome', 'templeColumns'],
    skyTop: '#1D52B5',
    skyMid: '#766AA6',
    skyHorizon: '#F7994F',
    stonePrimary: '#D9BC96',
    stoneAccent: '#FBE0A3'
  },
  uae: {
    key: 'uae',
    countryLabel: 'United Arab Emirates',
    monuments: ['Burj Khalifa', 'Sheikh Zayed Mosque', 'Burj Al Arab', 'Museum of the Future'],
    shapes: ['tower', 'minaretDome', 'operaSails', 'dome'],
    skyTop: '#184A9F',
    skyMid: '#596DB0',
    skyHorizon: '#F9A554',
    stonePrimary: '#ECEAE4',
    stoneAccent: '#FFE39D'
  },
  thailand: {
    key: 'thailand',
    countryLabel: 'Thailand',
    monuments: ['Wat Arun', 'Grand Palace', 'Wat Phra Kaew', 'Rama VIII Bridge'],
    shapes: ['sagrada', 'pagoda', 'dome', 'bridge'],
    skyTop: '#1A52B8',
    skyMid: '#6A6EB2',
    skyHorizon: '#F99D52',
    stonePrimary: '#E8C468',
    stoneAccent: '#FFF0A8'
  },
  netherlands: {
    key: 'netherlands',
    countryLabel: 'Netherlands',
    monuments: ['Kinderdijk Windmills', 'Rijksmuseum', 'Royal Palace Amsterdam', 'Erasmus Bridge'],
    shapes: ['windmill', 'palace', 'dome', 'bridge'],
    skyTop: '#1B55C0',
    skyMid: '#5179C2',
    skyHorizon: '#F7A15E',
    stonePrimary: '#C47758',
    stoneAccent: '#F8D49E'
  },
  russia: {
    key: 'russia',
    countryLabel: 'Russia',
    monuments: ["St. Basil's Cathedral", 'Moscow Kremlin', 'Winter Palace', 'Lakhta Center'],
    shapes: ['onionDomes', 'castle', 'palace', 'tower'],
    skyTop: '#18479E',
    skyMid: '#586AA8',
    skyHorizon: '#F48F56',
    stonePrimary: '#D8725A',
    stoneAccent: '#FAD887'
  },
  austria: {
    key: 'austria',
    countryLabel: 'Austria',
    monuments: ['Schönbrunn Palace', "St. Stephen's Cathedral", 'Belvedere', 'Alps'],
    shapes: ['palace', 'sagrada', 'dome', 'mountain'],
    skyTop: '#1A52B8',
    skyMid: '#4E7BC2',
    skyHorizon: '#F7A561',
    stonePrimary: '#E6D6AE',
    stoneAccent: '#FFF0C2'
  },
  singapore: {
    key: 'singapore',
    countryLabel: 'Singapore',
    monuments: ['Marina Bay Sands', 'Merlion', 'Supertree Grove', 'Helix Bridge'],
    shapes: ['bridge', 'statue', 'tower', 'operaSails'],
    skyTop: '#184FB3',
    skyMid: '#4B74BA',
    skyHorizon: '#F69A58',
    stonePrimary: '#E2E6EC',
    stoneAccent: '#FFE4A3'
  },
  peru: {
    key: 'peru',
    countryLabel: 'Peru',
    monuments: ['Machu Picchu', 'Lima Cathedral', 'Andes Peaks', 'Plaza Mayor'],
    shapes: ['mountain', 'pyramid', 'dome', 'templeColumns'],
    skyTop: '#1B56BA',
    skyMid: '#547CB8',
    skyHorizon: '#F8A158',
    stonePrimary: '#C7B89E',
    stoneAccent: '#F8DEB0'
  }
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderMonumentShape(
  kind: MonumentShapeKind,
  x: number,
  baseY: number,
  primary: string,
  accent: string
): string {
  switch (kind) {
    case 'pyramid':
      return `
        <g transform="translate(${x}, ${baseY})">
          <polygon points="-135,0 -35,-165 65,0" fill="${primary}" />
          <polygon points="-35,-165 65,0 15,-8" fill="#8D6538" opacity="0.45" />
          <polygon points="30,0 110,-125 185,0" fill="${primary}" />
          <polygon points="110,-125 185,0 142,-5" fill="#7D562D" opacity="0.42" />
          <line x1="-110" y1="-35" x2="40" y2="-35" stroke="${accent}" stroke-width="1.4" opacity="0.45" />
          <line x1="-88" y1="-70" x2="18" y2="-70" stroke="${accent}" stroke-width="1.4" opacity="0.45" />
        </g>`;
    case 'sphinx':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-85" y="-58" width="165" height="58" rx="14" fill="${primary}" />
          <rect x="-105" y="-22" width="52" height="22" rx="6" fill="${primary}" />
          <circle cx="-48" cy="-86" r="32" fill="${primary}" />
          <path d="M-82,-64 L-66,-116 L-28,-116 L-14,-64 Z" fill="${accent}" opacity="0.65" />
        </g>`;
    case 'pagoda':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-56" y="-42" width="112" height="42" fill="${primary}" />
          <path d="M-86,-42 Q0,-64 86,-42 L68,-54 L-68,-54 Z" fill="${accent}" />
          <rect x="-44" y="-86" width="88" height="32" fill="${primary}" />
          <path d="M-74,-86 Q0,-106 74,-86 L58,-98 L-58,-98 Z" fill="${accent}" />
          <rect x="-32" y="-128" width="64" height="30" fill="${primary}" />
          <path d="M-60,-128 Q0,-148 60,-128 L44,-140 L-44,-140 Z" fill="${accent}" />
          <rect x="-20" y="-168" width="40" height="28" fill="${primary}" />
          <path d="M-46,-168 Q0,-188 46,-168 L0,-212 Z" fill="${accent}" />
          <rect x="-3" y="-242" width="6" height="34" fill="${accent}" />
        </g>`;
    case 'greatWall':
      return `
        <g transform="translate(${x}, ${baseY})">
          <path d="M-155,-18 Q-90,-82 -20,-42 T145,-62 L145,0 L-155,0 Z" fill="#5D6457" opacity="0.85" />
          <rect x="-125" y="-92" width="42" height="60" fill="${primary}" />
          <rect x="-132" y="-102" width="56" height="14" fill="${accent}" />
          <rect x="42" y="-124" width="48" height="72" fill="${primary}" />
          <rect x="34" y="-134" width="64" height="14" fill="${accent}" />
          <path d="M-105,-68 Q-25,-98 55,-90" stroke="${accent}" stroke-width="10" fill="none" />
        </g>`;
    case 'sagrada':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-78" y="-115" width="156" height="115" fill="${primary}" />
          <polygon points="-70,-115 -56,-250 -42,-115" fill="${primary}" />
          <polygon points="-34,-115 -18,-282 -2,-115" fill="${accent}" />
          <polygon points="2,-115 18,-282 34,-115" fill="${accent}" />
          <polygon points="42,-115 56,-250 70,-115" fill="${primary}" />
          <circle cx="-56" cy="-254" r="7" fill="${accent}" />
          <circle cx="-18" cy="-286" r="8" fill="#FFF3C4" />
          <circle cx="18" cy="-286" r="8" fill="#FFF3C4" />
          <circle cx="56" cy="-254" r="7" fill="${accent}" />
          <rect x="-18" y="-65" width="36" height="65" rx="18" fill="#3B2B23" opacity="0.7" />
        </g>`;
    case 'aqueduct':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-140" y="-130" width="280" height="16" fill="${primary}" />
          <rect x="-140" y="-68" width="280" height="12" fill="${primary}" />
          ${[-112, -56, 0, 56, 112]
            .map(
              (ox) => `
              <rect x="${ox - 10}" y="-116" width="20" height="116" fill="${primary}" />
              <path d="M${ox - 16},-114 A16,16 0 0,1 ${ox + 16},-114" fill="none" stroke="${accent}" stroke-width="5" />
            `
            )
            .join('')}
        </g>`;
    case 'palace':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-125" y="-92" width="250" height="92" fill="${primary}" />
          <rect x="-132" y="-138" width="52" height="138" fill="${primary}" />
          <polygon points="-136,-138 -106,-184 -76,-138" fill="${accent}" />
          <rect x="80" y="-138" width="52" height="138" fill="${primary}" />
          <polygon points="76,-138 106,-184 136,-138" fill="${accent}" />
          <path d="M-45,-92 A45,42 0 0,1 45,-92 Z" fill="${accent}" />
          ${[-65, -25, 25, 65]
            .map((wx) => `<rect x="${wx - 8}" y="-64" width="16" height="32" rx="8" fill="#FFE79E" opacity="0.82" />`)
            .join('')}
        </g>`;
    case 'dome':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-95" y="-82" width="190" height="82" fill="${primary}" />
          <rect x="-60" y="-128" width="120" height="46" fill="${primary}" />
          <path d="M-64,-128 A64,68 0 0,1 64,-128 Z" fill="${accent}" />
          <rect x="-4" y="-216" width="8" height="24" fill="${accent}" />
          <circle cx="0" cy="-218" r="6" fill="#FFF3C4" />
          <rect x="-18" y="-56" width="36" height="56" rx="18" fill="#3B2B23" opacity="0.72" />
        </g>`;
    case 'tower':
      return `
        <g transform="translate(${x}, ${baseY})">
          <polygon points="-26,0 -10,-230 10,-230 26,0" fill="${primary}" />
          <circle cx="0" cy="-165" r="24" fill="${accent}" />
          <circle cx="0" cy="-220" r="14" fill="${accent}" />
          <rect x="-3" y="-295" width="6" height="68" fill="${accent}" />
          <circle cx="0" cy="-296" r="5" fill="#FFF5C8" />
        </g>`;
    case 'templeColumns':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-120" y="-18" width="240" height="18" fill="${primary}" />
          <polygon points="-124,-128 0,-182 124,-128" fill="${accent}" />
          <rect x="-118" y="-128" width="236" height="14" fill="${primary}" />
          ${[-98, -60, -20, 20, 60, 98]
            .map((cx) => `<rect x="${cx - 8}" y="-114" width="16" height="96" fill="${primary}" />`)
            .join('')}
        </g>`;
    case 'bridge':
      return `
        <g transform="translate(${x}, ${baseY})">
          <path d="M-155,-45 Q0,-172 155,-45" fill="none" stroke="${accent}" stroke-width="10" />
          <rect x="-165" y="-54" width="330" height="12" fill="${primary}" />
          <rect x="-92" y="-122" width="14" height="122" fill="${primary}" />
          <rect x="78" y="-122" width="14" height="122" fill="${primary}" />
          ${[-130, -60, -25, 25, 60, 130]
            .map((bx) => `<line x1="${bx}" y1="-98" x2="${bx}" y2="-54" stroke="${accent}" stroke-width="3" />`)
            .join('')}
        </g>`;
    case 'statue':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-32" y="-58" width="64" height="58" fill="${primary}" />
          <rect x="-16" y="-175" width="32" height="118" fill="${accent}" />
          <rect x="-92" y="-160" width="184" height="14" rx="6" fill="${accent}" />
          <circle cx="0" cy="-194" r="18" fill="${accent}" />
        </g>`;
    case 'operaSails':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-145" y="-22" width="290" height="22" fill="#8C99AB" />
          <path d="M-135,-22 Q-110,-152 -42,-22 Z" fill="${primary}" />
          <path d="M-72,-22 Q-38,-182 22,-22 Z" fill="${accent}" />
          <path d="M-12,-22 Q28,-148 82,-22 Z" fill="${primary}" />
          <path d="M52,-22 Q95,-118 138,-22 Z" fill="${accent}" />
        </g>`;
    case 'mountain':
      return `
        <g transform="translate(${x}, ${baseY})">
          <polygon points="-155,0 -55,-175 45,0" fill="#5E6E85" />
          <polygon points="-55,-175 -16,-110 -86,-108" fill="#F8F6F0" />
          <polygon points="-30,0 65,-205 160,0" fill="#46566E" />
          <polygon points="65,-205 104,-125 28,-122" fill="#FFFFFF" />
        </g>`;
    case 'castle':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-92" y="-108" width="184" height="108" fill="${primary}" />
          <rect x="-105" y="-168" width="38" height="168" fill="${primary}" />
          <polygon points="-108,-168 -86,-222 -64,-168" fill="${accent}" />
          <rect x="-24" y="-196" width="48" height="196" fill="${primary}" />
          <polygon points="-28,-196 0,-256 28,-196" fill="${accent}" />
          <rect x="67" y="-168" width="38" height="168" fill="${primary}" />
          <polygon points="64,-168 86,-222 108,-168" fill="${accent}" />
        </g>`;
    case 'gate':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-112" y="-132" width="224" height="28" fill="${accent}" />
          <rect x="-98" y="-104" width="28" height="104" fill="${primary}" />
          <rect x="-46" y="-104" width="28" height="104" fill="${primary}" />
          <rect x="18" y="-104" width="28" height="104" fill="${primary}" />
          <rect x="70" y="-104" width="28" height="104" fill="${primary}" />
          <rect x="-28" y="-158" width="56" height="26" rx="8" fill="${accent}" />
        </g>`;
    case 'windmill':
      return `
        <g transform="translate(${x}, ${baseY})">
          <polygon points="-42,0 -22,-152 22,-152 42,0" fill="${primary}" />
          <path d="M-24,-152 Q0,-188 24,-152 Z" fill="${accent}" />
          <line x1="-68" y1="-206" x2="68" y2="-70" stroke="${accent}" stroke-width="8" />
          <line x1="68" y1="-206" x2="-68" y2="-70" stroke="${accent}" stroke-width="8" />
        </g>`;
    case 'onionDomes':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-95" y="-95" width="190" height="95" fill="${primary}" />
          <rect x="-72" y="-150" width="38" height="55" fill="${primary}" />
          <path d="M-78,-150 C-88,-178 -53,-196 -53,-212 C-53,-196 -18,-178 -28,-150 Z" fill="${accent}" />
          <rect x="-24" y="-182" width="48" height="87" fill="${primary}" />
          <path d="M-32,-182 C-44,-216 0,-238 0,-260 C0,-238 44,-216 32,-182 Z" fill="#F25C54" />
          <rect x="34" y="-150" width="38" height="55" fill="${primary}" />
          <path d="M28,-150 C18,-178 53,-196 53,-212 C53,-178 88,-178 78,-150 Z" fill="${accent}" />
        </g>`;
    case 'minaretDome':
      return `
        <g transform="translate(${x}, ${baseY})">
          <rect x="-90" y="-85" width="180" height="85" fill="${primary}" />
          <path d="M-65,-85 A65,65 0 0,1 65,-85 Z" fill="${accent}" />
          <rect x="-112" y="-212" width="16" height="212" fill="${primary}" />
          <polygon points="-114,-212 -104,-248 -94,-212" fill="${accent}" />
          <rect x="96" y="-212" width="16" height="212" fill="${primary}" />
          <polygon points="94,-212 104,-248 114,-212" fill="${accent}" />
        </g>`;
  }
}

function hashCountrySeed(countryName: string): number {
  let hash = 0;
  for (let i = 0; i < countryName.length; i += 1) {
    hash = (hash * 31 + countryName.charCodeAt(i)) >>> 0;
  }
  return hash;
}

const GENERIC_SHAPE_POOL: MonumentShapeKind[] = [
  'castle',
  'dome',
  'tower',
  'bridge',
  'palace',
  'gate',
  'templeColumns',
  'mountain'
];

export function resolveCountryCollageSpec(
  key: string,
  countryLabel: string,
  monumentName?: string
): CountryMonumentSpec {
  if (COUNTRY_COLLAGE_SPECS[key]) {
    return COUNTRY_COLLAGE_SPECS[key];
  }

  const normalizedSlug = countryLabel.trim().toLowerCase();
  for (const spec of Object.values(COUNTRY_COLLAGE_SPECS)) {
    if (spec.countryLabel.toLowerCase() === normalizedSlug) {
      return spec;
    }
  }

  const seed = hashCountrySeed(countryLabel || 'Global');
  const shapes: MonumentShapeKind[] = [0, 1, 2, 3].map(
    (idx) => GENERIC_SHAPE_POOL[(seed + idx * 3) % GENERIC_SHAPE_POOL.length]
  );

  return {
    key,
    countryLabel,
    monuments: monumentName
      ? monumentName.split(/[,&]/).map((s) => s.trim()).filter(Boolean)
      : [`${countryLabel} Heritage`, `${countryLabel} Skyline`],
    shapes,
    skyTop: '#1A54C4',
    skyMid: '#5174BF',
    skyHorizon: '#F79D56',
    stonePrimary: '#DEC096',
    stoneAccent: '#FFE2A6'
  };
}

/**
 * Generates an uncropped 3:1 panoramic waterfront monument collage SVG Data URI
 * matching the sunset mirrored horizon aesthetic so any selected or typed country
 * displays an edge-to-edge monument collage with zero cut edges.
 */
export function buildCountryMonumentCollageDataUri(
  key: string,
  countryLabel: string,
  monumentName?: string
): string {
  const spec = resolveCountryCollageSpec(key, countryLabel, monumentName);
  const horizonY = 445;
  const slots = [255, 675, 1125, 1545];

  const monumentsMarkup = spec.shapes
    .slice(0, 4)
    .map((shape, idx) =>
      renderMonumentShape(shape, slots[idx], horizonY, spec.stonePrimary, spec.stoneAccent)
    )
    .join('');

  const treeClusters = [90, 445, 895, 1340, 1710]
    .map(
      (tx) => `
      <g transform="translate(${tx}, ${horizonY})">
        <circle cx="-26" cy="-18" r="24" fill="#184730" />
        <circle cx="0" cy="-28" r="30" fill="#215B3E" />
        <circle cx="28" cy="-18" r="22" fill="#184730" />
      </g>`
    )
    .join('');

  const promenadeLights = Array.from({ length: 24 }, (_, idx) => {
    const lx = 45 + idx * 75;
    return `<circle cx="${lx}" cy="${horizonY + 4}" r="3.2" fill="#FFE69A" />`;
  }).join('');

  const shimmerLines = Array.from({ length: 14 }, (_, idx) => {
    const ly = horizonY + 18 + idx * 9;
    const lw = 110 + ((idx * 53) % 140);
    const lx = 80 + ((idx * 173) % 1520);
    return `<line x1="${lx}" y1="${ly}" x2="${lx + lw}" y2="${ly}" stroke="#FFE7AF" stroke-width="1.6" opacity="0.26" />`;
  }).join('');

  const safeTitle = escapeXml(`${spec.countryLabel} Monument Collage`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1800 600" width="2171" height="724" role="img" aria-label="${safeTitle}">
  <defs>
    <linearGradient id="skyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${spec.skyTop}" />
      <stop offset="56%" stop-color="${spec.skyMid}" />
      <stop offset="100%" stop-color="${spec.skyHorizon}" />
    </linearGradient>
    <radialGradient id="sunsetGlow" cx="50%" cy="68%" r="55%">
      <stop offset="0%" stop-color="#FFD480" stop-opacity="0.72" />
      <stop offset="60%" stop-color="#F78F52" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#1A54C4" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="waterGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#C9834D" />
      <stop offset="45%" stop-color="#536888" />
      <stop offset="100%" stop-color="#182B49" />
    </linearGradient>
  </defs>

  <rect width="1800" height="600" fill="url(#skyGrad)" />
  <rect width="1800" height="450" fill="url(#sunsetGlow)" />

  <ellipse cx="320" cy="128" rx="220" ry="26" fill="#FFE0A6" opacity="0.22" />
  <ellipse cx="980" cy="96" rx="280" ry="30" fill="#FFD39B" opacity="0.2" />
  <ellipse cx="1490" cy="138" rx="210" ry="24" fill="#FFE2B3" opacity="0.18" />

  <g id="monuments">
    ${monumentsMarkup}
    ${treeClusters}
  </g>

  <rect x="0" y="${horizonY}" width="1800" height="155" fill="url(#waterGrad)" />
  <g transform="translate(0, ${horizonY * 2 + 6}) scale(1, -1)" opacity="0.34">
    ${monumentsMarkup}
    ${treeClusters}
  </g>
  <rect x="0" y="${horizonY}" width="1800" height="8" fill="#172330" />
  ${promenadeLights}
  ${shimmerLines}
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
