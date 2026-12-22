import loginShowcaseImg from '../assets/images/login_global_exchange_1793684765710.webp';
import verifiedBannerImg from '../assets/images/verified_connect_banner.webp';
import gameTitleBgImg from '../assets/images/game_lexicon_title_bg_1795276394431.webp';

const DEFAULT_HERO_MONUMENTS_IMAGE = '/assets/aistudio/hero_monuments_1440.webp';
export const DEFAULT_HERO_MONUMENTS_MOBILE_IMAGE = '/assets/aistudio/hero_monuments_800.webp';

import roomLondonImg from '../assets/images/room_london_uk_1795320718013.webp';
import roomBerlinImg from '../assets/images/room_berlin_de_1795320718104.webp';
import roomMadridImg from '../assets/images/room_madrid_es_1795320718441.webp';
import roomParisImg from '../assets/images/room_paris_fr_1795320718425.webp';
import roomRomeImg from '../assets/images/room_rome_it_1795320717662.webp';
import roomKyotoImg from '../assets/images/room_kyoto_ja_1795320717479.webp';
import roomShanghaiImg from '../assets/images/room_shanghai_zh_1795320717808.webp';
import roomLisbonImg from '../assets/images/room_lisbon_pt_1795320718575.webp';
import roomLondonMobileImg from '../assets/images/room_london_uk_1795320718013_480.webp';
import roomBerlinMobileImg from '../assets/images/room_berlin_de_1795320718104_480.webp';
import roomMadridMobileImg from '../assets/images/room_madrid_es_1795320718441_480.webp';
import roomParisMobileImg from '../assets/images/room_paris_fr_1795320718425_480.webp';
import roomRomeMobileImg from '../assets/images/room_rome_it_1795320717662_480.webp';
import roomKyotoMobileImg from '../assets/images/room_kyoto_ja_1795320717479_480.webp';
import roomShanghaiMobileImg from '../assets/images/room_shanghai_zh_1795320717808_480.webp';
import roomLisbonMobileImg from '../assets/images/room_lisbon_pt_1795320718575_480.webp';

import monumentCollageGermanyImg from '../assets/images/monument_collage_germany_wide.webp';
import monumentCollageUsaImg from '../assets/images/monument_collage_usa_wide.webp';
import monumentCollageUkImg from '../assets/images/monument_collage_uk_wide.webp';
import monumentCollageFranceImg from '../assets/images/monument_collage_france_wide.webp';
import monumentCollageItalyImg from '../assets/images/monument_collage_italy_wide.webp';
import monumentCollageJapanImg from '../assets/images/monument_collage_japan_wide.webp';

import avatarHannahImg from '../assets/images/avatar_hannah_lindner_1794935276832.webp';
import avatarMaxImg from '../assets/images/avatar_maximilian_krause_1794935277052.webp';
import avatarSarahImg from '../assets/images/avatar_sarah_jenkins_1794935277812.webp';
import avatarElenaImg from '../assets/images/avatar_elena_morales_1794935278463.webp';
import avatarAlexImg from '../assets/images/avatar_alex_rivera_1794935278060.webp';
import {
  CountryMonumentKey,
  CountryMonumentMeta,
  resolveCountryMonumentMeta
} from '../services/countryMonumentLogic';
import { buildCountryMonumentCollageDataUri } from '../services/countryCollageGenerator';

export const BRAND_IMAGES = {
  logo: '/assets/aistudio/logo_128.webp',
  loginShowcase: loginShowcaseImg,
  studyHubHero: DEFAULT_HERO_MONUMENTS_IMAGE,
  studyHubHeroMobile: DEFAULT_HERO_MONUMENTS_MOBILE_IMAGE,
  verifiedBanner: verifiedBannerImg,
  gameTitleBg: gameTitleBgImg,
  roomPhotos: {
    en: roomLondonImg,
    de: roomBerlinImg,
    es: roomMadridImg,
    fr: roomParisImg,
    it: roomRomeImg,
    ja: roomKyotoImg,
    zh: roomShanghaiImg,
    pt: roomLisbonImg
  } as Record<string, string>,
  roomPhotosMobile: {
    en: roomLondonMobileImg,
    de: roomBerlinMobileImg,
    es: roomMadridMobileImg,
    fr: roomParisMobileImg,
    it: roomRomeMobileImg,
    ja: roomKyotoMobileImg,
    zh: roomShanghaiMobileImg,
    pt: roomLisbonMobileImg
  } as Record<string, string>,
  countryMonuments: {
    india: DEFAULT_HERO_MONUMENTS_IMAGE,
    germany: monumentCollageGermanyImg,
    usa: monumentCollageUsaImg,
    uk: monumentCollageUkImg,
    france: monumentCollageFranceImg,
    italy: monumentCollageItalyImg,
    japan: monumentCollageJapanImg,
    global: DEFAULT_HERO_MONUMENTS_IMAGE
  } as Partial<Record<CountryMonumentKey, string>>,
  avatars: {
    hannah: avatarHannahImg,
    maximilian: avatarMaxImg,
    sarah: avatarSarahImg,
    elena: avatarElenaImg,
    alex: avatarAlexImg
  }
} as const;

export function resolveCountryMonumentAsset(
  country?: string | null
): CountryMonumentMeta & { imageUrl: string } {
  const meta = resolveCountryMonumentMeta(country);
  const staticCollage = BRAND_IMAGES.countryMonuments[meta.key];

  return {
    ...meta,
    imageUrl:
      staticCollage ||
      buildCountryMonumentCollageDataUri(meta.key, meta.countryLabel, meta.monumentName)
  };
}

const NAMED_AVATAR_MAP: Record<string, string> = {
  'hannah lindner': avatarHannahImg,
  'dr. hannah lindner': avatarHannahImg,
  'claire bennett': avatarSarahImg,
  'sarah jenkins': avatarSarahImg,
  'camille moreau': avatarElenaImg,
  'camille dupont': avatarElenaImg,
  'maximilian krause': avatarMaxImg,
  'lorenzo conti': avatarAlexImg,
  'rafael nogueira': avatarMaxImg,
  'elena morales': avatarElenaImg,
  'elena rostova': avatarHannahImg,
  'sofia martinez': avatarElenaImg,
  'alex rivera': avatarAlexImg,
  'alex mercer': avatarAlexImg,
  'marco rossi': avatarMaxImg
};

/**
 * Resolves a bundled local portrait image when available for known hosts, teachers,
 * partners, or learners; otherwise returns the caller-supplied URL or fallback.
 */
export function resolvePortraitAsset(name?: string | null, rawUrl?: string | null): string | undefined {
  const cleanName = (name || '').trim().toLowerCase();
  if (cleanName && NAMED_AVATAR_MAP[cleanName]) {
    return NAMED_AVATAR_MAP[cleanName];
  }
  if (rawUrl && !rawUrl.includes('images.unsplash.com')) {
    return rawUrl;
  }
  return undefined;
}
