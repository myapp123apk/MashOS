import type { AppDefinition } from '../core/types.ts';
import { auth, db, handleFirestoreError, initFirebase, OperationType } from '../core/firebase.ts';
import { notifications } from '../core/notifications.ts';
import { escapeHTML, refreshIcons, safeRemoveItem } from '../core/utils.ts';
import { doc, getDoc, runTransaction } from 'firebase/firestore';

import doomComicImg from '../assets/images/doom_doomsday_comic_1796638692400.jpg';
import thorComicImg from '../assets/images/avengers_thunder_comic_1796638752918.jpg';
import reedComicImg from '../assets/images/reed_richards_comic_1796638693283.jpg';
import cyclopsComicImg from '../assets/images/cyclops_xmen_comic_1796638679184.jpg';
import scarletWitchComicImg from '../assets/images/scarlet_witch_comic_1796638708445.jpg';
import stormComicImg from '../assets/images/storm_xmen_comic_1796638678612.jpg';

type ForgeGender = 'MALE' | 'FEMALE';
type ForgeSide = 'avengers' | 'fantastic_four' | 'x_men';
type ForgeView = 'landing' | 'form' | 'matching' | 'reveal';

interface MarvelHeroDef {
  id: string;
  name: string;
  feature: string;
  side: ForgeSide | 'doomsday';
  gender: ForgeGender | 'ALL';
  accentColor: string;
  secondaryColor: string;
  bgDark: string;
  imageUrl: string;
  isDoom?: boolean;
}

interface ForgedCardClaim {
  claimId: string;
  ownerUid: string;
  userName: string;
  gender: ForgeGender;
  chosenSide: ForgeSide;
  characterId: string;
  characterName: string;
  characterFeature: string;
  isDoom: boolean;
  forgeNumber: number;
  createdAt: number;
}

function makeComicHeroSvg(opts: {
  bgTop: string;
  bgBottom: string;
  burstColor: string;
  inkColor: string;
  motifSvg: string;
}): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${opts.bgTop}"/>
        <stop offset="100%" stop-color="${opts.bgBottom}"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="44%" r="54%">
        <stop offset="0%" stop-color="${opts.burstColor}" stop-opacity="0.85"/>
        <stop offset="55%" stop-color="${opts.burstColor}" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="${opts.bgBottom}" stop-opacity="0"/>
      </radialGradient>
      <pattern id="halftone" width="14" height="14" patternUnits="userSpaceOnUse">
        <circle cx="7" cy="7" r="2.2" fill="#000000" fill-opacity="0.22"/>
      </pattern>
      <pattern id="speedlines" width="600" height="800" patternUnits="userSpaceOnUse">
        <g stroke="${opts.burstColor}" stroke-opacity="0.18" stroke-width="3">
          <line x1="300" y1="350" x2="0" y2="0"/>
          <line x1="300" y1="350" x2="150" y2="0"/>
          <line x1="300" y1="350" x2="300" y2="0"/>
          <line x1="300" y1="350" x2="450" y2="0"/>
          <line x1="300" y1="350" x2="600" y2="0"/>
          <line x1="300" y1="350" x2="600" y2="200"/>
          <line x1="300" y1="350" x2="600" y2="420"/>
          <line x1="300" y1="350" x2="600" y2="660"/>
          <line x1="300" y1="350" x2="600" y2="800"/>
          <line x1="300" y1="350" x2="360" y2="800"/>
          <line x1="300" y1="350" x2="180" y2="800"/>
          <line x1="300" y1="350" x2="0" y2="800"/>
          <line x1="300" y1="350" x2="0" y2="540"/>
          <line x1="300" y1="350" x2="0" y2="280"/>
        </g>
      </pattern>
    </defs>
    <rect width="600" height="800" fill="url(#bg)"/>
    <rect width="600" height="800" fill="url(#speedlines)"/>
    <circle cx="300" cy="350" r="320" fill="url(#glow)"/>
    <rect width="600" height="800" fill="url(#halftone)"/>
    <g stroke="${opts.inkColor}" stroke-linecap="round" stroke-linejoin="round">
      ${opts.motifSvg}
    </g>
    <rect x="14" y="14" width="572" height="772" fill="none" stroke="#090b0f" stroke-width="10"/>
    <rect x="24" y="24" width="552" height="752" fill="none" stroke="${opts.burstColor}" stroke-opacity="0.55" stroke-width="2"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const DOOM_HERO: MarvelHeroDef = {
  id: 'doctor_doom',
  name: 'Doctor Doom',
  feature: 'Sovereign of Latveria • Master of Science & Sorcery',
  side: 'doomsday',
  gender: 'ALL',
  accentColor: '#10b981',
  secondaryColor: '#a7f3d0',
  bgDark: '#06120c',
  imageUrl: doomComicImg,
  isDoom: true
};

const MARVEL_HEROES: MarvelHeroDef[] = [
  // AVENGERS - MALE
  {
    id: 'thor',
    name: 'Thor',
    feature: 'God of Thunder • Wielder of Mjolnir & Stormbreaker',
    side: 'avengers',
    gender: 'MALE',
    accentColor: '#38bdf8',
    secondaryColor: '#ef4444',
    bgDark: '#0b1526',
    imageUrl: thorComicImg
  },
  {
    id: 'iron_man',
    name: 'Iron Man',
    feature: 'Genius Billionaire • Bleeding Edge Arc Armor',
    side: 'avengers',
    gender: 'MALE',
    accentColor: '#ef4444',
    secondaryColor: '#facc15',
    bgDark: '#240709',
    imageUrl: makeComicHeroSvg({
      bgTop: '#450a0a',
      bgBottom: '#120304',
      burstColor: '#facc15',
      inkColor: '#09090b',
      motifSvg: `
        <path d="M180 650 L215 410 L300 385 L385 410 L420 650 Z" fill="#b91c1c" stroke-width="8"/>
        <path d="M210 185 Q300 135 390 185 L408 320 Q395 405 300 422 Q205 405 192 320 Z" fill="#dc2626" stroke-width="8"/>
        <path d="M235 202 L276 230 L324 230 L365 202 L374 318 L345 385 L255 385 L226 318 Z" fill="#facc15" stroke-width="6"/>
        <polygon points="242,272 288,284 282,298 242,290" fill="#38bdf8" stroke-width="4"/>
        <polygon points="358,272 312,284 318,298 358,290" fill="#38bdf8" stroke-width="4"/>
        <circle cx="300" cy="505" r="46" fill="#0ea5e9" stroke-width="7"/>
        <polygon points="300,473 328,522 272,522" fill="#e0f2fe" stroke-width="4"/>
        <circle cx="155" cy="510" r="32" fill="#7dd3fc" stroke-width="5"/>
        <circle cx="445" cy="510" r="32" fill="#7dd3fc" stroke-width="5"/>
      `
    })
  },
  {
    id: 'captain_america',
    name: 'Captain America',
    feature: 'First Avenger • Unbreakable Vibranium Shield',
    side: 'avengers',
    gender: 'MALE',
    accentColor: '#3b82f6',
    secondaryColor: '#ef4444',
    bgDark: '#091530',
    imageUrl: makeComicHeroSvg({
      bgTop: '#1e3a8a',
      bgBottom: '#070f26',
      burstColor: '#60a5fa',
      inkColor: '#090b10',
      motifSvg: `
        <path d="M185 660 L218 425 L300 400 L382 425 L415 660 Z" fill="#1d4ed8" stroke-width="8"/>
        <circle cx="300" cy="345" r="168" fill="#dc2626" stroke-width="9"/>
        <circle cx="300" cy="345" r="130" fill="#f8fafc" stroke-width="7"/>
        <circle cx="300" cy="345" r="92" fill="#dc2626" stroke-width="7"/>
        <circle cx="300" cy="345" r="56" fill="#1d4ed8" stroke-width="7"/>
        <polygon points="300,295 313,332 352,332 321,355 332,392 300,370 268,392 279,355 248,332 287,332" fill="#f8fafc" stroke-width="4"/>
      `
    })
  },
  {
    id: 'black_panther',
    name: 'Black Panther',
    feature: 'King of Wakanda • Kinetic Vibranium Suit',
    side: 'avengers',
    gender: 'MALE',
    accentColor: '#a855f7',
    secondaryColor: '#e9d5ff',
    bgDark: '#120721',
    imageUrl: makeComicHeroSvg({
      bgTop: '#2e1065',
      bgBottom: '#090312',
      burstColor: '#c084fc',
      inkColor: '#020617',
      motifSvg: `
        <path d="M190 660 L225 420 L300 390 L375 420 L410 660 Z" fill="#18181b" stroke-width="8"/>
        <path d="M210 175 L235 120 L268 175 L332 175 L365 120 L390 175 L395 315 Q365 395 300 412 Q235 395 205 315 Z" fill="#09090b" stroke-width="8"/>
        <polygon points="242,272 286,288 265,302" fill="#f8fafc" stroke-width="4"/>
        <polygon points="358,272 314,288 335,302" fill="#f8fafc" stroke-width="4"/>
        <path d="M215 445 Q300 505 385 445" fill="none" stroke="#c084fc" stroke-width="10"/>
        <path d="M235 470 L248 510 M270 482 L276 526 M300 488 L300 532 M330 482 L324 526 M365 470 L352 510" stroke="#e9d5ff" stroke-width="8"/>
      `
    })
  },

  // AVENGERS - FEMALE
  {
    id: 'scarlet_witch',
    name: 'Scarlet Witch',
    feature: 'Mistress of Chaos Magic • Multiverse Reality Weaver',
    side: 'avengers',
    gender: 'FEMALE',
    accentColor: '#f43f5e',
    secondaryColor: '#fda4af',
    bgDark: '#230610',
    imageUrl: scarletWitchComicImg
  },
  {
    id: 'captain_marvel',
    name: 'Captain Marvel',
    feature: 'Cosmic Binary Hero • Hyper-Photon Energy Blast',
    side: 'avengers',
    gender: 'FEMALE',
    accentColor: '#f59e0b',
    secondaryColor: '#3b82f6',
    bgDark: '#1b1106',
    imageUrl: makeComicHeroSvg({
      bgTop: '#991b1b',
      bgBottom: '#0f172a',
      burstColor: '#fbbf24',
      inkColor: '#090b10',
      motifSvg: `
        <path d="M165 660 L215 400 L300 375 L385 400 L435 660 Z" fill="#1d4ed8" stroke-width="8"/>
        <path d="M215 400 L300 485 L385 400 L360 545 L300 515 L240 545 Z" fill="#dc2626" stroke-width="7"/>
        <polygon points="300,205 322,300 415,322 322,344 300,440 278,344 185,322 278,300" fill="#fde047" stroke-width="7"/>
        <circle cx="300" cy="322" r="24" fill="#fffbeb" stroke-width="5"/>
      `
    })
  },
  {
    id: 'black_widow',
    name: 'Black Widow',
    feature: 'Master Avenger Spy • Dual Widow Bite Gauntlets',
    side: 'avengers',
    gender: 'FEMALE',
    accentColor: '#ef4444',
    secondaryColor: '#fca5a5',
    bgDark: '#190507',
    imageUrl: makeComicHeroSvg({
      bgTop: '#27272a',
      bgBottom: '#09090b',
      burstColor: '#ef4444',
      inkColor: '#000000',
      motifSvg: `
        <polygon points="205,195 395,195 325,355 395,525 205,525 275,355" fill="#dc2626" stroke-width="9"/>
        <polygon points="240,225 360,225 312,338 360,490 240,490 288,338" fill="#ef4444" stroke-width="4"/>
        <circle cx="150" cy="355" r="24" fill="#38bdf8" stroke-width="5"/>
        <circle cx="450" cy="355" r="24" fill="#38bdf8" stroke-width="5"/>
      `
    })
  },

  // FANTASTIC FOUR - MALE
  {
    id: 'reed_richards',
    name: 'Reed Richards',
    feature: 'Mister Fantastic • Quantum Genius & Elastic Might',
    side: 'fantastic_four',
    gender: 'MALE',
    accentColor: '#38bdf8',
    secondaryColor: '#bae6fd',
    bgDark: '#061a2e',
    imageUrl: reedComicImg
  },
  {
    id: 'human_torch',
    name: 'Human Torch',
    feature: 'Flame On! • Supernova Plasma Flight',
    side: 'fantastic_four',
    gender: 'MALE',
    accentColor: '#f97316',
    secondaryColor: '#fde047',
    bgDark: '#260b04',
    imageUrl: makeComicHeroSvg({
      bgTop: '#c2410c',
      bgBottom: '#1c0602',
      burstColor: '#fde047',
      inkColor: '#0c0402',
      motifSvg: `
        <path d="M300 110 C365 190 435 250 405 360 C445 330 465 415 415 510 C385 570 350 615 300 635 C250 615 215 570 185 510 C135 415 155 330 195 360 C165 250 235 190 300 110 Z" fill="#f97316" stroke-width="8"/>
        <path d="M300 175 C345 235 385 280 365 365 C390 350 400 415 365 485 C340 535 320 565 300 580 C280 565 260 535 235 485 C200 415 210 350 235 365 C215 280 255 235 300 175 Z" fill="#fde047" stroke-width="5"/>
        <circle cx="300" cy="405" r="82" fill="#0f172a" stroke-width="7"/>
        <path d="M312 355 L268 418 L328 418 M312 355 L312 452" fill="none" stroke="#38bdf8" stroke-width="14"/>
      `
    })
  },
  {
    id: 'the_thing',
    name: 'The Thing',
    feature: 'Clobberin’ Time • Indestructible Tectonic Might',
    side: 'fantastic_four',
    gender: 'MALE',
    accentColor: '#fb923c',
    secondaryColor: '#fdba74',
    bgDark: '#1f1006',
    imageUrl: makeComicHeroSvg({
      bgTop: '#9a3412',
      bgBottom: '#140904',
      burstColor: '#fb923c',
      inkColor: '#090502',
      motifSvg: `
        <polygon points="170,220 265,165 335,165 430,220 455,375 395,495 205,495 145,375" fill="#ea580c" stroke-width="9"/>
        <path d="M175 265 L295 295 L425 265" fill="none" stroke="#090502" stroke-width="11"/>
        <polygon points="215,310 278,325 268,350 218,342" fill="#f8fafc" stroke-width="5"/>
        <polygon points="385,310 322,325 332,350 382,342" fill="#f8fafc" stroke-width="5"/>
        <path d="M225 405 L375 405 M265 165 L278 245 M335 165 L322 245 M160 365 L235 385 M440 365 L365 385" fill="none" stroke="#090502" stroke-width="7"/>
        <circle cx="300" cy="575" r="56" fill="#0284c7" stroke-width="7"/>
        <path d="M308 542 L278 584 L322 584 M308 542 L308 608" fill="none" stroke="#f8fafc" stroke-width="10"/>
      `
    })
  },

  // FANTASTIC FOUR - FEMALE
  {
    id: 'invisible_woman',
    name: 'Invisible Woman',
    feature: 'Psionic Protector • Invisible Force Fields & Shields',
    side: 'fantastic_four',
    gender: 'FEMALE',
    accentColor: '#38bdf8',
    secondaryColor: '#e0f2fe',
    bgDark: '#04192b',
    imageUrl: makeComicHeroSvg({
      bgTop: '#0369a1',
      bgBottom: '#061529',
      burstColor: '#7dd3fc',
      inkColor: '#021224',
      motifSvg: `
        <circle cx="300" cy="360" r="215" fill="#38bdf8" fill-opacity="0.16" stroke="#bae6fd" stroke-width="7"/>
        <circle cx="300" cy="360" r="160" fill="#7dd3fc" fill-opacity="0.22" stroke="#e0f2fe" stroke-width="5" stroke-dasharray="18 10"/>
        <circle cx="300" cy="360" r="102" fill="#0284c7" stroke="#f8fafc" stroke-width="8"/>
        <path d="M316 302 L262 378 L334 378 M316 302 L316 418" fill="none" stroke="#f8fafc" stroke-width="16"/>
      `
    })
  },
  {
    id: 'valeria_richards',
    name: 'Marvel Girl (Valeria)',
    feature: 'Quantum Prodigy • Multiverse Future Architect',
    side: 'fantastic_four',
    gender: 'FEMALE',
    accentColor: '#60a5fa',
    secondaryColor: '#ffffff',
    bgDark: '#07142b',
    imageUrl: makeComicHeroSvg({
      bgTop: '#1d4ed8',
      bgBottom: '#050d1e',
      burstColor: '#93c5fd',
      inkColor: '#040914',
      motifSvg: `
        <polygon points="300,150 475,255 475,465 300,570 125,465 125,255" fill="#1e40af" fill-opacity="0.65" stroke="#bfdbfe" stroke-width="8"/>
        <polygon points="300,205 425,280 425,440 300,515 175,440 175,280" fill="#0284c7" stroke="#f8fafc" stroke-width="6"/>
        <path d="M314 300 L264 374 L334 374 M314 300 L314 416" fill="none" stroke="#ffffff" stroke-width="16"/>
      `
    })
  },

  // X-MEN - MALE
  {
    id: 'cyclops',
    name: 'Cyclops',
    feature: 'X-Men Field Leader • Ruby-Quartz Optic Blast',
    side: 'x_men',
    gender: 'MALE',
    accentColor: '#eab308',
    secondaryColor: '#ef4444',
    bgDark: '#0b152a',
    imageUrl: cyclopsComicImg
  },
  {
    id: 'wolverine',
    name: 'Wolverine',
    feature: 'Weapon X • Unbreakable Adamantium Claws',
    side: 'x_men',
    gender: 'MALE',
    accentColor: '#eab308',
    secondaryColor: '#cbd5e1',
    bgDark: '#1b1404',
    imageUrl: makeComicHeroSvg({
      bgTop: '#ca8a04',
      bgBottom: '#111827',
      burstColor: '#fde047',
      inkColor: '#09090b',
      motifSvg: `
        <path d="M180 295 L235 155 L285 265 L315 265 L365 155 L420 295 L380 425 L220 425 Z" fill="#facc15" stroke-width="8"/>
        <path d="M180 295 L235 155 L282 260 L238 355 Z" fill="#09090b" stroke-width="5"/>
        <path d="M420 295 L365 155 L318 260 L362 355 Z" fill="#09090b" stroke-width="5"/>
        <polygon points="236,305 276,320 250,336" fill="#f8fafc" stroke-width="3"/>
        <polygon points="364,305 324,320 350,336" fill="#f8fafc" stroke-width="3"/>
        <path d="M140 620 L230 390 M290 650 L330 400 M430 620 L420 395" fill="none" stroke="#e2e8f0" stroke-width="18"/>
        <path d="M140 620 L230 390 M290 650 L330 400 M430 620 L420 395" fill="none" stroke="#94a3b8" stroke-width="6"/>
      `
    })
  },
  {
    id: 'nightcrawler',
    name: 'Nightcrawler',
    feature: 'Bamf Teleporter • Shadow-Dimension Acrobat',
    side: 'x_men',
    gender: 'MALE',
    accentColor: '#6366f1',
    secondaryColor: '#f43f5e',
    bgDark: '#120d2e',
    imageUrl: makeComicHeroSvg({
      bgTop: '#312e81',
      bgBottom: '#09051a',
      burstColor: '#818cf8',
      inkColor: '#05020f',
      motifSvg: `
        <circle cx="235" cy="330" r="95" fill="#4338ca" fill-opacity="0.55" stroke-width="6"/>
        <circle cx="365" cy="310" r="105" fill="#6366f1" fill-opacity="0.55" stroke-width="6"/>
        <circle cx="300" cy="400" r="115" fill="#1e1b4b" stroke="#a5b4fc" stroke-width="7"/>
        <path d="M235 330 L365 460 M365 330 L235 460" stroke="#dc2626" stroke-width="18"/>
        <polygon points="248,290 282,308 258,318" fill="#fde047" stroke-width="3"/>
        <polygon points="352,290 318,308 342,318" fill="#fde047" stroke-width="3"/>
      `
    })
  },

  // X-MEN - FEMALE
  {
    id: 'storm',
    name: 'Storm',
    feature: 'Goddess of Weather • Omega-Level Tempest & Lightning',
    side: 'x_men',
    gender: 'FEMALE',
    accentColor: '#e2e8f0',
    secondaryColor: '#38bdf8',
    bgDark: '#0b1220',
    imageUrl: stormComicImg
  },
  {
    id: 'jean_grey',
    name: 'Jean Grey',
    feature: 'Phoenix Force Avatar • Omega Cosmic Telepath',
    side: 'x_men',
    gender: 'FEMALE',
    accentColor: '#f59e0b',
    secondaryColor: '#ef4444',
    bgDark: '#260c04',
    imageUrl: makeComicHeroSvg({
      bgTop: '#b91c1c',
      bgBottom: '#1a0602',
      burstColor: '#fde047',
      inkColor: '#0b0301',
      motifSvg: `
        <path d="M300 470 C210 385 110 300 120 190 C180 250 245 275 300 220 C355 275 420 250 480 190 C490 300 390 385 300 470 Z" fill="#f59e0b" stroke-width="8"/>
        <path d="M300 430 C235 365 170 305 175 230 C220 270 265 288 300 245 C335 288 380 270 425 230 C430 305 365 365 300 430 Z" fill="#fef08a" stroke-width="5"/>
        <circle cx="300" cy="335" r="38" fill="#ffffff" stroke-width="6"/>
        <path d="M250 530 L350 630 M350 530 L250 630" stroke="#fde047" stroke-width="14"/>
      `
    })
  },
  {
    id: 'rogue',
    name: 'Rogue',
    feature: 'Southern Powerhouse • Mutant Energy Absorption & Flight',
    side: 'x_men',
    gender: 'FEMALE',
    accentColor: '#22c55e',
    secondaryColor: '#eab308',
    bgDark: '#061f10',
    imageUrl: makeComicHeroSvg({
      bgTop: '#15803d',
      bgBottom: '#061a0e',
      burstColor: '#facc15',
      inkColor: '#050e08',
      motifSvg: `
        <circle cx="300" cy="360" r="145" fill="#facc15" stroke-width="9"/>
        <circle cx="300" cy="360" r="110" fill="#166534" stroke-width="7"/>
        <path d="M235 295 L365 425 M365 295 L235 425" stroke="#facc15" stroke-width="22"/>
        <circle cx="300" cy="360" r="195" fill="none" stroke="#86efac" stroke-opacity="0.6" stroke-width="5" stroke-dasharray="14 10"/>
      `
    })
  }
];

const memoryClaims = new Map<string, ForgedCardClaim>();
const memoryStats = { totalForged: 0, doomForgedCount: 0, lastDoomBlock: -1 };

const SIDE_META: Record<ForgeSide, {
  label: string;
  tagline: string;
  champion: string;
  image: string;
  crest: string;
  borderClass: string;
  bgClass: string;
  accentHex: string;
}> = {
  avengers: {
    label: 'Avengers',
    tagline: 'Earth’s Mightiest Heroes',
    champion: 'Thor',
    image: thorComicImg,
    crest: 'A',
    borderClass: 'border-red-500/60 hover:border-red-400',
    bgClass: 'from-red-950/90 via-slate-950/85 to-blue-950/90',
    accentHex: '#ef4444'
  },
  fantastic_four: {
    label: 'Fantastic Four',
    tagline: 'First Family of the Multiverse',
    champion: 'Reed Richards',
    image: reedComicImg,
    crest: '4',
    borderClass: 'border-sky-500/60 hover:border-sky-400',
    bgClass: 'from-sky-950/90 via-slate-950/85 to-indigo-950/90',
    accentHex: '#38bdf8'
  },
  x_men: {
    label: 'X-Men',
    tagline: 'Children of the Atom',
    champion: 'Cyclops',
    image: cyclopsComicImg,
    crest: 'X',
    borderClass: 'border-amber-500/60 hover:border-amber-400',
    bgClass: 'from-amber-950/85 via-slate-950/85 to-blue-950/90',
    accentHex: '#eab308'
  }
};

function findHeroById(characterId: string): MarvelHeroDef {
  if (characterId === DOOM_HERO.id) return DOOM_HERO;
  return MARVEL_HEROES.find(h => h.id === characterId) || MARVEL_HEROES[0];
}

function normalizePhoneDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

async function computePhoneHash(digits: string): Promise<string> {
  const input = `mashos_marvel_forge_v1:${digits}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-hex hash if subtle crypto unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= input.charCodeAt(i) + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  return part.repeat(4).slice(0, 64);
}

function getMemoryClaim(phoneHash: string): ForgedCardClaim | null {
  return memoryClaims.get(phoneHash) || null;
}

function saveMemoryClaim(claim: ForgedCardClaim): void {
  memoryClaims.set(claim.claimId, claim);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

class MarvelCardForgeController {
  private view: ForgeView = 'landing';
  private userName = '';
  private gender: ForgeGender = 'MALE';
  private phoneRaw = '';
  private chosenSide: ForgeSide = 'avengers';
  private errorMsg = '';
  private activeClaim: ForgedCardClaim | null = null;
  private wasAlreadyForged = false;
  private isExporting = false;
  private rootEl: HTMLElement | null = null;

  public mount(winEl: HTMLElement) {
    this.rootEl = winEl.querySelector('#marvel-card-forge-root');
    safeRemoveItem('mashos_marvel_forge_claims_v1');
    safeRemoveItem('mashos_marvel_forge_local_stats_v1');
    initFirebase();
    this.render();
  }

  public resetToLanding() {
    this.view = 'landing';
    this.errorMsg = '';
    this.activeClaim = null;
    this.wasAlreadyForged = false;
    this.render();
  }

  public enterMultiverse() {
    this.view = 'form';
    this.errorMsg = '';
    this.render();
  }

  public backToForm() {
    this.view = 'form';
    this.errorMsg = '';
    this.wasAlreadyForged = false;
    this.render();
  }

  public setUserName(val: string) {
    this.userName = val;
  }

  public setPhone(val: string) {
    this.phoneRaw = val;
  }

  public setGender(g: ForgeGender) {
    this.gender = g;
    this.render();
  }

  public setSide(s: ForgeSide) {
    this.chosenSide = s;
    this.render();
  }

  private pickHeroForSide(side: ForgeSide, gender: ForgeGender, isDoom: boolean): MarvelHeroDef {
    if (isDoom) return DOOM_HERO;
    const pool = MARVEL_HEROES.filter(h => h.side === side && h.gender === gender);
    const fallback = MARVEL_HEROES.filter(h => h.side === side);
    const list = pool.length > 0 ? pool : fallback;
    return list[Math.floor(Math.random() * list.length)] || DOOM_HERO;
  }

  public async forgeCard() {
    const cleanName = this.userName.trim().slice(0, 80);
    const digits = normalizePhoneDigits(this.phoneRaw);

    if (cleanName.length < 2) {
      this.errorMsg = 'Please enter your name (at least 2 characters).';
      this.render();
      return;
    }
    if (digits.length < 7 || digits.length > 15) {
      this.errorMsg = 'Please enter a valid phone number (7 to 15 digits) as your Multiverse Frequency.';
      this.render();
      return;
    }

    this.errorMsg = '';
    this.view = 'matching';
    this.render();

    const minDelay = new Promise(resolve => setTimeout(resolve, 1650));

    try {
      const phoneHash = await computePhoneHash(digits);
      const result = await this.claimOrForgeCard({
        phoneHash,
        userName: cleanName,
        gender: this.gender,
        chosenSide: this.chosenSide
      });

      await minDelay;

      this.activeClaim = result.claim;
      this.wasAlreadyForged = result.alreadyForged;
      this.view = 'reveal';
      this.render();
    } catch (err: any) {
      await minDelay;
      this.view = 'form';
      this.errorMsg = err?.message || 'Unable to forge card right now. Please try again.';
      this.render();
    }
  }

  private async claimOrForgeCard(params: {
    phoneHash: string;
    userName: string;
    gender: ForgeGender;
    chosenSide: ForgeSide;
  }): Promise<{ claim: ForgedCardClaim; alreadyForged: boolean }> {
    const cachedClaim = getMemoryClaim(params.phoneHash);
    if (cachedClaim) {
      return { claim: cachedClaim, alreadyForged: true };
    }

    const currentUser = auth?.currentUser;
    if (db && currentUser) {
      const claimRef = doc(db, 'marvel_forge_claims', params.phoneHash);
      const statsRef = doc(db, 'marvel_forge_stats', 'global_doomsday_counter');

      try {
        const existingSnap = await getDoc(claimRef);
        if (existingSnap.exists()) {
          const existing = existingSnap.data() as ForgedCardClaim;
          saveMemoryClaim(existing);
          return { claim: existing, alreadyForged: true };
        }
      } catch (err) {
        console.warn('Marvel forge lookup warning:', err);
      }

      try {
        let alreadyForged = false;
        const claim = await runTransaction(db, async (tx) => {
          const claimSnap = await tx.get(claimRef);
          if (claimSnap.exists()) {
            alreadyForged = true;
            return claimSnap.data() as ForgedCardClaim;
          }

          const statsSnap = await tx.get(statsRef);
          const statsData = statsSnap.exists() ? statsSnap.data() : null;
          const prevTotal = typeof statsData?.totalForged === 'number' ? statsData.totalForged : 0;
          const prevDoomCount = typeof statsData?.doomForgedCount === 'number' ? statsData.doomForgedCount : 0;
          const prevLastDoomBlock = typeof statsData?.lastDoomBlock === 'number' ? statsData.lastDoomBlock : -1;

          const nextTotal = prevTotal + 1;
          const currentBlock = Math.floor((nextTotal - 1) / 50);
          const posInBlock = ((nextTotal - 1) % 50) + 1;
          const remainingInBlock = 51 - posInBlock;

          // Strictly 1 in every 50 users gets forged as Dr. Doom (uniform within each 50-user block)
          let isDoom = false;
          if (prevLastDoomBlock < currentBlock) {
            isDoom = Math.floor(Math.random() * remainingInBlock) === 0;
          }

          const hero = this.pickHeroForSide(params.chosenSide, params.gender, isDoom);
          const now = Date.now();
          const newClaim: ForgedCardClaim = {
            claimId: params.phoneHash,
            ownerUid: currentUser.uid,
            userName: params.userName,
            gender: params.gender,
            chosenSide: params.chosenSide,
            characterId: hero.id,
            characterName: hero.name,
            characterFeature: hero.feature,
            isDoom,
            forgeNumber: nextTotal,
            createdAt: now
          };

          const newStats = {
            totalForged: nextTotal,
            doomForgedCount: isDoom ? prevDoomCount + 1 : prevDoomCount,
            lastDoomBlock: isDoom ? currentBlock : prevLastDoomBlock,
            lastUpdatedByUid: currentUser.uid,
            updatedAt: now
          };

          tx.set(statsRef, newStats);
          tx.set(claimRef, newClaim);
          return newClaim;
        });

        saveMemoryClaim(claim);
        return { claim, alreadyForged };
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('permission') || msg.includes('denied')) {
          try {
            handleFirestoreError(err, OperationType.WRITE, `marvel_forge_claims/${params.phoneHash}`);
          } catch {
            // Fall through with user-friendly message
          }
        }
        throw new Error('Could not complete cloud forge lock. Verify your connection and try again.');
      }
    }

    // Session in-memory fallback when running offline/unauthenticated (nothing persisted to localStorage)
    const nextTotal = (memoryStats.totalForged || 0) + 1;
    const currentBlock = Math.floor((nextTotal - 1) / 50);
    const posInBlock = ((nextTotal - 1) % 50) + 1;
    const remainingInBlock = 51 - posInBlock;
    const isDoom = memoryStats.lastDoomBlock < currentBlock && Math.floor(Math.random() * remainingInBlock) === 0;
    const hero = this.pickHeroForSide(params.chosenSide, params.gender, isDoom);

    const claim: ForgedCardClaim = {
      claimId: params.phoneHash,
      ownerUid: 'local_user',
      userName: params.userName,
      gender: params.gender,
      chosenSide: params.chosenSide,
      characterId: hero.id,
      characterName: hero.name,
      characterFeature: hero.feature,
      isDoom,
      forgeNumber: nextTotal,
      createdAt: Date.now()
    };

    memoryStats.totalForged = nextTotal;
    if (isDoom) {
      memoryStats.doomForgedCount += 1;
      memoryStats.lastDoomBlock = currentBlock;
    }

    saveMemoryClaim(claim);
    return { claim, alreadyForged: false };
  }

  private async renderCardToPngBlob(claim: ForgedCardClaim): Promise<Blob> {
    const hero = findHeroById(claim.characterId);
    const width = 900;
    const height = 1200;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    // Base fill
    ctx.fillStyle = hero.bgDark;
    ctx.fillRect(0, 0, width, height);

    // Draw hero comic background cover-fit
    try {
      const img = await loadImageElement(hero.imageUrl);
      const scale = Math.max(width / img.width, height / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    } catch {
      // Graceful comic gradient fallback if image decode fails
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, hero.bgDark);
      grad.addColorStop(1, '#090b0f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    // Top scrim for crisp character name readability
    const topGrad = ctx.createLinearGradient(0, 0, 0, 320);
    topGrad.addColorStop(0, 'rgba(4, 7, 10, 0.94)');
    topGrad.addColorStop(0.55, 'rgba(4, 7, 10, 0.62)');
    topGrad.addColorStop(1, 'rgba(4, 7, 10, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, width, 320);

    // Bottom scrim for user name + character feature at bottom-left
    const botGrad = ctx.createLinearGradient(0, height - 420, 0, height);
    botGrad.addColorStop(0, 'rgba(4, 7, 10, 0)');
    botGrad.addColorStop(0.35, 'rgba(4, 7, 10, 0.72)');
    botGrad.addColorStop(1, 'rgba(4, 7, 10, 0.96)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, height - 420, width, 420);

    // Outer comic frame & Doomsday inner border
    ctx.strokeStyle = '#06080b';
    ctx.lineWidth = 22;
    ctx.strokeRect(11, 11, width - 22, height - 22);
    ctx.strokeStyle = hero.accentColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(24, 24, width - 48, height - 48);

    // Top accent bar + Avengers: Doomsday / Side subtitle
    ctx.fillStyle = hero.accentColor;
    ctx.fillRect(48, 48, 86, 6);

    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = claim.isDoom ? '#6ee7b7' : '#e2e8f0';
    ctx.textBaseline = 'top';
    const subLabel = claim.isDoom
      ? 'AVENGERS: DOOMSDAY  •  1 IN 50 ANOMALY'
      : `AVENGERS: DOOMSDAY  •  ${SIDE_META[claim.chosenSide].label.toUpperCase()}`;
    ctx.fillText(subLabel, 48, 66);

    // Character Name at the TOP
    ctx.font = '900 72px system-ui, -apple-system, Impact, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 18;
    ctx.fillText(claim.characterName.toUpperCase(), 48, 102);
    ctx.shadowBlur = 0;

    // Bottom Left: User Name + Character Feature
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = hero.accentColor;
    ctx.fillText(`FORGED FOR  #${claim.forgeNumber}`, 48, height - 208);

    ctx.font = '900 50px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(claim.userName.toUpperCase(), 48, height - 148);

    ctx.font = '600 28px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#e2e8f0';
    const featureLines = wrapCanvasLines(ctx, claim.characterFeature, width - 110);
    featureLines.slice(0, 2).forEach((line, idx) => {
      ctx.fillText(line, 48, height - 96 + idx * 36);
    });

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode card PNG'));
      }, 'image/png');
    });
  }

  public async downloadCard() {
    if (!this.activeClaim || this.isExporting) return;
    this.isExporting = true;
    this.render();
    try {
      const blob = await this.renderCardToPngBlob(this.activeClaim);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeChar = this.activeClaim.characterName.replace(/[^a-zA-Z0-9]+/g, '_');
      const safeUser = this.activeClaim.userName.replace(/[^a-zA-Z0-9]+/g, '_');
      a.href = url;
      a.download = `MarvelCard_${safeChar}_${safeUser}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      console.warn('Card download failed:', err);
      notifications.add('Download Failed', 'Unable to export card image.', 'error', { appId: 'marvelcardforge' });
    } finally {
      this.isExporting = false;
      this.render();
    }
  }

  public async shareCard() {
    if (!this.activeClaim || this.isExporting) return;
    this.isExporting = true;
    this.render();
    const shareText = this.activeClaim.isDoom
      ? `I hit the 1-in-50 Avengers: Doomsday anomaly in Marvel Card Forge and got forged as ${this.activeClaim.characterName}! (${this.activeClaim.characterFeature})`
      : `I entered Marvel Card Forge (${SIDE_META[this.activeClaim.chosenSide].label}) and got forged as ${this.activeClaim.characterName}! — ${this.activeClaim.characterFeature}`;

    try {
      const blob = await this.renderCardToPngBlob(this.activeClaim);
      const file = new File([blob], 'marvel-card-forge.png', { type: 'image/png' });

      if (typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function') {
        const nav = navigator as any;
        if (!nav.canShare || nav.canShare({ files: [file] })) {
          await nav.share({
            title: `Marvel Card Forge — ${this.activeClaim.characterName}`,
            text: shareText,
            files: [file]
          });
          return;
        }
        await nav.share({
          title: `Marvel Card Forge — ${this.activeClaim.characterName}`,
          text: shareText,
          url: window.location.href
        });
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} ${window.location.href}`);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(`${shareText} ${window.location.href}`);
          }
        } catch { /* ignore */ }
      }
    } finally {
      this.isExporting = false;
      this.render();
    }
  }

  private renderLanding(): string {
    return `
      <div class="relative flex flex-col items-center justify-center min-h-full px-5 py-6 text-center bg-[#06090c] overflow-hidden">
        <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(16,185,129,0.22),transparent_62%)]"></div>

        <div class="relative z-10 max-w-md w-full flex flex-col items-center">
          <div class="text-[11px] font-bold tracking-[0.28em] uppercase text-emerald-400 mb-1">
            Avengers: Doomsday
          </div>
          <h1 class="text-2xl sm:text-3xl font-black tracking-tight uppercase text-white mb-4">
            Marvel Card Forge
          </h1>

          <div class="relative w-60 sm:w-68 aspect-[3/4] rounded-xl overflow-hidden border-2 border-emerald-500/60 shadow-[0_0_45px_rgba(16,185,129,0.28)] bg-emerald-950/60 mb-4">
            <img src="${escapeHTML(doomComicImg)}"
                 alt="Doctor Doom - Avengers: Doomsday"
                 referrerpolicy="no-referrer"
                 class="w-full h-full object-cover"/>
            <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25"></div>
            <div class="absolute bottom-3 left-3 right-3 text-left">
              <div class="text-[10px] font-bold tracking-[0.22em] uppercase text-emerald-400">Latverian Sovereign</div>
              <div class="text-lg font-black uppercase tracking-wide text-white leading-tight">Dr. Doom</div>
            </div>
          </div>

          <p class="text-sm sm:text-base font-bold text-emerald-300 tracking-wide mb-5">
            Only 1 in 50 people get forged as Dr. Doom
          </p>

          <button onclick="window.MashMarvelForge.enterMultiverse()"
            class="w-full sm:w-auto px-8 py-3.5 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-black text-sm uppercase tracking-[0.14em] rounded-lg shadow-[0_10px_30px_rgba(16,185,129,0.35)] border border-emerald-300/60 transition cursor-pointer">
            Enter the Multiverse
          </button>
        </div>
      </div>
    `;
  }

  private renderForm(): string {
    const sides: ForgeSide[] = ['avengers', 'fantastic_four', 'x_men'];
    return `
      <div class="relative min-h-full bg-[#070a0e] text-slate-100 px-5 py-5 overflow-y-auto">
        <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_10%,rgba(16,185,129,0.12),transparent_50%)]"></div>

        <div class="relative z-10 max-w-2xl mx-auto">
          <div class="flex items-center justify-between border-b border-white/10 pb-3 mb-5">
            <div>
              <div class="text-[10px] font-bold tracking-[0.24em] uppercase text-emerald-400">Avengers: Doomsday</div>
              <h2 class="text-xl font-black uppercase tracking-tight text-white">Multiverse Identity Forge</h2>
            </div>
            <button onclick="window.MashMarvelForge.resetToLanding()"
              class="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/15 rounded-lg text-[11px] font-semibold text-slate-300 transition cursor-pointer">
              Back
            </button>
          </div>

          ${this.errorMsg ? `
            <div class="mb-4 px-3.5 py-2.5 bg-red-950/70 border border-red-500/60 rounded-lg text-xs text-red-200 font-medium">
              ${escapeHTML(this.errorMsg)}
            </div>
          ` : ''}

          <div class="space-y-5">
            <!-- Your Name -->
            <div>
              <label for="mcf-name-input" class="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-1.5">
                Your Name
              </label>
              <input id="mcf-name-input"
                type="text"
                maxlength="80"
                value="${escapeHTML(this.userName)}"
                oninput="window.MashMarvelForge.setUserName(this.value)"
                placeholder="Enter your name"
                class="w-full h-11 px-3.5 bg-[#0f151d] border border-white/15 focus:border-emerald-400 rounded-lg text-sm text-white placeholder-slate-500 outline-none transition"/>
            </div>

            <!-- You are (MALE / FEMALE) + Frequency (Phone no.) -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div class="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-1.5">
                  You are
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                  <button type="button" onclick="window.MashMarvelForge.setGender('MALE')"
                    class="h-11 rounded-lg font-black text-xs tracking-[0.16em] uppercase border transition cursor-pointer ${
                      this.gender === 'MALE'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                        : 'bg-[#0f151d] text-slate-300 border-white/15 hover:border-white/35'
                    }">
                    MALE
                  </button>
                  <button type="button" onclick="window.MashMarvelForge.setGender('FEMALE')"
                    class="h-11 rounded-lg font-black text-xs tracking-[0.16em] uppercase border transition cursor-pointer ${
                      this.gender === 'FEMALE'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                        : 'bg-[#0f151d] text-slate-300 border-white/15 hover:border-white/35'
                    }">
                    FEMALE
                  </button>
                </div>
              </div>

              <div>
                <label for="mcf-phone-input" class="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-1.5">
                  Your Frequency (Phone no.)
                </label>
                <input id="mcf-phone-input"
                  type="tel"
                  inputmode="numeric"
                  autocomplete="tel"
                  value="${escapeHTML(this.phoneRaw)}"
                  oninput="window.MashMarvelForge.setPhone(this.value)"
                  placeholder="e.g. 9876543210"
                  class="w-full h-11 px-3.5 bg-[#0f151d] border border-white/15 focus:border-emerald-400 rounded-lg text-sm text-white placeholder-slate-500 font-mono outline-none transition"/>
                <div class="text-[10px] text-slate-400 mt-1">Each phone number can forge one card only.</div>
              </div>
            </div>

            <!-- Choose your side -->
            <div>
              <div class="block text-xs font-bold uppercase tracking-wider text-slate-200 mb-2">
                Choose your side
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                ${sides.map(sideKey => {
                  const meta = SIDE_META[sideKey];
                  const selected = this.chosenSide === sideKey;
                  return `
                    <button type="button" onclick="window.MashMarvelForge.setSide('${sideKey}')"
                      class="group relative h-40 rounded-xl overflow-hidden border-2 text-left transition cursor-pointer bg-gradient-to-br ${meta.bgClass} ${
                        selected
                          ? 'border-emerald-400 ring-2 ring-emerald-400/50 scale-[1.01] shadow-[0_12px_28px_rgba(0,0,0,0.65)]'
                          : meta.borderClass + ' opacity-85 hover:opacity-100'
                      }">
                      <img src="${escapeHTML(meta.image)}"
                           alt="${escapeHTML(meta.champion)} - ${escapeHTML(meta.label)}"
                           referrerpolicy="no-referrer"
                           class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"/>
                      <div class="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-black/20"></div>
                      <div class="absolute top-2.5 left-2.5 w-7 h-7 rounded bg-black/75 border border-white/25 flex items-center justify-center font-black text-sm text-white">
                        ${escapeHTML(meta.crest)}
                      </div>
                      ${selected ? `
                        <div class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-black text-[10px] uppercase tracking-wider">
                          Selected
                        </div>
                      ` : ''}
                      <div class="absolute bottom-2.5 left-3 right-3">
                        <div class="text-sm font-black uppercase tracking-wide text-white">${escapeHTML(meta.label)}</div>
                        <div class="text-[11px] text-slate-300 font-medium">${escapeHTML(meta.champion)} • ${escapeHTML(meta.tagline)}</div>
                      </div>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>

            <!-- Submit CTA -->
            <div class="pt-1">
              <button type="button" onclick="window.MashMarvelForge.forgeCard()"
                class="w-full h-12 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 font-black text-sm uppercase tracking-[0.16em] rounded-lg shadow-[0_10px_28px_rgba(16,185,129,0.3)] border border-emerald-300/60 transition cursor-pointer">
                See who You are!
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderMatching(): string {
    return `
      <div class="relative flex flex-col items-center justify-center min-h-full px-6 py-8 bg-[#06090c] text-center overflow-hidden">
        <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(16,185,129,0.22),transparent_65%)]"></div>

        <div class="relative z-10 w-72 sm:w-80 aspect-[3/4] rounded-xl border-2 border-emerald-400/70 bg-[#0b1116] shadow-[0_0_55px_rgba(16,185,129,0.32)] flex flex-col items-center justify-center p-6 overflow-hidden">
          <div class="w-16 h-16 rounded-full border-4 border-emerald-500/30 border-t-emerald-400 animate-spin mb-6"></div>
          <div class="text-[11px] font-bold tracking-[0.26em] uppercase text-emerald-400 mb-2">
            Avengers: Doomsday
          </div>
          <h2 class="text-xl font-black uppercase tracking-wide text-white leading-snug">
            Finding your match in MARVEL
          </h2>
          <p class="text-xs text-slate-400 mt-3">
            Scanning multiverse frequency for ${escapeHTML(this.userName.trim() || 'Traveler')}...
          </p>
        </div>
      </div>
    `;
  }

  private renderReveal(): string {
    if (!this.activeClaim) return this.renderLanding();
    const claim = this.activeClaim;
    const hero = findHeroById(claim.characterId);
    const sideLabel = claim.isDoom ? 'DOOMSDAY ANOMALY' : SIDE_META[claim.chosenSide].label.toUpperCase();

    return `
      <div class="relative flex flex-col items-center justify-start min-h-full px-5 py-5 bg-[#06090c] text-slate-100 overflow-y-auto">
        <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,${claim.isDoom ? 'rgba(16,185,129,0.25)' : 'rgba(59,130,246,0.18)'},transparent_60%)]"></div>

        <div class="relative z-10 w-full max-w-md flex flex-col items-center">
          ${this.wasAlreadyForged ? `
            <div class="w-full mb-3 px-3.5 py-2 bg-amber-950/75 border border-amber-400/60 rounded-lg text-[11px] text-amber-200 font-semibold text-center">
              This phone number has already forged a card. Showing your locked Multiverse Card.
            </div>
          ` : claim.isDoom ? `
            <div class="w-full mb-3 px-3.5 py-2 bg-emerald-950/85 border border-emerald-400/70 rounded-lg text-[11px] text-emerald-200 font-bold tracking-wider uppercase text-center">
              1-in-50 Multiverse Anomaly Unlocked — Doctor Doom!
            </div>
          ` : ''}

          <!-- Collectible Character Card -->
          <div class="relative w-72 sm:w-80 aspect-[3/4] rounded-xl overflow-hidden border-[3px] shadow-[0_22px_60px_rgba(0,0,0,0.85)] select-none bg-[#0a0f14]"
               style="border-color: ${escapeHTML(hero.accentColor)};">
            <!-- Comic Style Hero Background -->
            <img src="${escapeHTML(hero.imageUrl)}"
                 alt="${escapeHTML(claim.characterName)} comic card background"
                 referrerpolicy="no-referrer"
                 class="absolute inset-0 w-full h-full object-cover"/>

            <!-- High-contrast top & bottom scrims -->
            <div class="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/92 via-black/55 to-transparent"></div>
            <div class="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/95 via-black/75 to-transparent"></div>

            <!-- Inner Comic Frame Line -->
            <div class="pointer-events-none absolute inset-2 rounded-lg border border-white/25"></div>

            <!-- TOP: Character Name -->
            <div class="relative z-10 p-4 pt-3.5 text-left">
              <div class="text-[10px] font-bold tracking-[0.22em] uppercase" style="color: ${escapeHTML(hero.accentColor)};">
                Avengers: Doomsday • ${escapeHTML(sideLabel)}
              </div>
              <h2 class="text-2xl sm:text-[26px] font-black uppercase tracking-wide text-white leading-tight drop-shadow-[0_3px_10px_rgba(0,0,0,0.95)] mt-0.5">
                ${escapeHTML(claim.characterName)}
              </h2>
            </div>

            <!-- BOTTOM LEFT: User's Name & Character's Feature -->
            <div class="absolute bottom-4 left-4 right-4 z-10 text-left">
              <div class="text-[10px] font-bold tracking-[0.2em] uppercase" style="color: ${escapeHTML(hero.accentColor)};">
                Forged Identity #${claim.forgeNumber}
              </div>
              <div class="text-lg sm:text-xl font-black uppercase tracking-wide text-white leading-tight mt-0.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
                ${escapeHTML(claim.userName)}
              </div>
              <div class="text-xs font-semibold text-slate-200 leading-snug mt-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                ${escapeHTML(claim.characterFeature)}
              </div>
            </div>
          </div>

          <!-- Share & Download Buttons -->
          <div class="w-72 sm:w-80 grid grid-cols-2 gap-3 mt-4">
            <button type="button" onclick="window.MashMarvelForge.shareCard()" ${this.isExporting ? 'disabled' : ''}
              class="h-11 bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs uppercase tracking-wider rounded-lg flex items-center justify-center space-x-2 transition cursor-pointer disabled:opacity-50">
              <i data-lucide="share-2" class="w-4 h-4"></i>
              <span>Share</span>
            </button>
            <button type="button" onclick="window.MashMarvelForge.downloadCard()" ${this.isExporting ? 'disabled' : ''}
              class="h-11 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-lg flex items-center justify-center space-x-2 transition cursor-pointer disabled:opacity-50">
              <i data-lucide="download" class="w-4 h-4"></i>
              <span>${this.isExporting ? 'Exporting...' : 'Download'}</span>
            </button>
          </div>

          <button type="button" onclick="window.MashMarvelForge.backToForm()"
            class="mt-3 text-xs font-semibold text-slate-400 hover:text-white transition cursor-pointer">
            Look up another frequency
          </button>
        </div>
      </div>
    `;
  }

  public render() {
    if (!this.rootEl) {
      this.rootEl = document.getElementById('marvel-card-forge-root');
    }
    if (!this.rootEl) return;

    if (this.view === 'landing') {
      this.rootEl.innerHTML = this.renderLanding();
    } else if (this.view === 'form') {
      this.rootEl.innerHTML = this.renderForm();
    } else if (this.view === 'matching') {
      this.rootEl.innerHTML = this.renderMatching();
    } else {
      this.rootEl.innerHTML = this.renderReveal();
    }

    refreshIcons(this.rootEl);
  }
}

export const marvelForgeController = new MarvelCardForgeController();
(window as any).MashMarvelForge = marvelForgeController;

export const marvelCardForgeApp: AppDefinition = {
  id: 'marvelcardforge',
  name: 'Marvel Card Forge',
  icon: 'shield',
  width: '860px',
  height: '660px',
  render() {
    return `<div id="marvel-card-forge-root" class="w-full h-full bg-[#06090c] text-white overflow-y-auto select-none"></div>`;
  },
  onMount(winEl: HTMLElement) {
    marvelForgeController.mount(winEl);
  }
};
