// Franchise regions, in the order they unlock: Kanto, then Johto, then Hoenn, then Sinnoh, then Unova, then Kalos, then Alola. Each region is plain data: its dex
// range, eight gyms in badge order and one final opponent. A later region is a new entry here, not new season code
// (see "Franchise regions" in the README).
import { EVOLUTIONS, POKEMON, type Mon, type PokeType } from '../data/pokemon';

/** A CPU team in the league: a gym (with its badge) or the region's final opponent. */
export interface LeagueTeam {
  name: string;
  abbr: string;
  color: string;
  color2: string;
  leader: string;
  /** Types this team's GM favors in the draft. */
  types: PokeType[];
  /** Added to every rating in games (each rating stops at 99): gyms get tougher in badge order and the final opponent is the final boss. 0 to `MAX_BOOST`. */
  boost: number;
  gym?: number;
  badge?: string;
  elite?: boolean;
  /** Dex number of the team's star: first on its fixed roster (`gymRosters.ts`) and always starting. Every gym and finale has one. */
  star?: number;
}

/** The largest boost a gym or final opponent may carry. */
export const MAX_BOOST = 17;

/** A region's team. Franchise rosters are fixed (`gymRosters.ts`); later regions add a city. */
export interface RegionTeam extends LeagueTeam {
  /** City, for the gym's floor. */
  city?: string;
  /** Display name for the final opponent, e.g. "Johto Elite Four & Champion Lance". */
  title?: string;
}

export interface RegionDef {
  id: string;
  /** Unlock order: 0 is open from the start, each next region needs the one before it. */
  index: number;
  name: string;
  generation: number;
  /** Inclusive National Dex range the region adds to the franchise pool. */
  dex: [number, number];
  /**
   * The region's own legendaries and mythicals: the only ones the gym drafter (`cpuDraftPool`) may take. It says nothing about the user's draft, free agents or trades.
   */
  legendaries: number[];
  /**
   * Dex numbers inside `dex` that were in the game before the region was added: they stay in every franchise pool,
   * locked region or not, so nobody loses a Pokémon they could already draft.
   */
  open?: number[];
  /**
   * The region's Pokémon do not join a franchise's free agency until the league enters the region (`enterRegion`), instead of
   * when the franchise is created. Set where a region was added after saves and new franchises already existed without its
   * Pokémon, so those franchises (and their seeded free agents) stay exactly as they were. Unova, Kalos and Alola set it.
   */
  lateFreeAgents?: boolean;
  /** Eight gyms in badge order (`gym` 1..8). */
  gyms: RegionTeam[];
  /** The ninth opponent, last in the schedule: one composite team (the only mode for now). */
  finale: RegionTeam;
}

/** Bump when any region's fixed gym rosters (`gymRosters.ts`), stars or boosts change: older saves rebuild their gyms and Elite once on load. */
export const GYMS_REV = 17;
/** The name from when only Kanto's teams were rebuilt. */
export const KANTO_GYMS_REV = GYMS_REV;

export const KANTO: RegionDef = {
  id: 'kanto',
  index: 0,
  name: 'Kanto',
  generation: 1,
  dex: [1, 151],
  legendaries: [144, 145, 146, 150, 151],
  // The star is the gym's best Gen 1 family Pokémon of its type or its legendary. Boosts are fixed numbers that take each card
  // to a set game strength (card OVR plus boost) against the 91 OVR test team; they never read the user's rating. Here:
  // 91, 92, 93 for gyms 1-3, then 95, 97, 99, 100, 101, and 105 for the Elite. Giovanni plays at least even with Blaine.
  gyms: [
    { name: 'Pewter Boulders', abbr: 'PEW', color: '#a38c63', color2: '#2e271b', leader: 'Brock', types: ['Rock'], boost: 10, gym: 1, badge: 'Boulder', star: 112 },
    { name: 'Cerulean Cascades', abbr: 'CER', color: '#2bb3d6', color2: '#0b2c38', leader: 'Misty', types: ['Water'], boost: 8, gym: 2, badge: 'Cascade', star: 9 },
    { name: 'Vermilion Thunder', abbr: 'VER', color: '#f2c522', color2: '#3a2f06', leader: 'Lt. Surge', types: ['Electric'], boost: 7, gym: 3, badge: 'Thunder', star: 145 },
    { name: 'Celadon Rainbows', abbr: 'CEL', color: '#5cb85c', color2: '#13301a', leader: 'Erika', types: ['Grass'], boost: 10, gym: 4, badge: 'Rainbow', star: 3 },
    { name: 'Fuchsia Ninjas', abbr: 'FCH', color: '#b04fc4', color2: '#2d1236', leader: 'Koga', types: ['Poison'], boost: 10, gym: 5, badge: 'Soul', star: 144 },
    { name: 'Saffron Psychics', abbr: 'SAF', color: '#f2668b', color2: '#3a1220', leader: 'Sabrina', types: ['Psychic'], boost: 10, gym: 6, badge: 'Marsh', star: 151 },
    { name: 'Cinnabar Volcanoes', abbr: 'CIN', color: '#e8622c', color2: '#3d160b', leader: 'Blaine', types: ['Fire'], boost: 11, gym: 7, badge: 'Volcano', star: 146 },
    { name: 'Viridian Quakes', abbr: 'VIR', color: '#7c9a3a', color2: '#1e2a0e', leader: 'Giovanni', types: ['Ground'], boost: 9, gym: 8, badge: 'Earth', star: 150 },
  ],
  finale: { name: 'Indigo Elite', abbr: 'E4', color: '#d4a017', color2: '#2a2106', leader: 'The Elite Four', types: ['Ice', 'Fighting', 'Ghost', 'Dragon'], boost: 12, elite: true, star: 149 },
};

/**
 * Johto, Hoenn, Sinnoh, Unova, Kalos and Alola, like Kanto, field fixed rosters (`gymRosters.ts`). Boosts are all the boost a team ever gets
 * (bar `KANTO_RETURN_BUMP`). Against the 91 OVR test team each later region is harder overall, gyms 1-3 stay well under
 * gyms 6-8, and the finals play at 106 (Johto), 107 (Hoenn), 108 (Sinnoh), 109 (Unova), 110 (Kalos) and 111 (Alola), each at or above its gym 8.
 */
export const JOHTO: RegionDef = {
  id: 'johto',
  index: 1,
  name: 'Johto',
  generation: 2,
  dex: [152, 251],
  legendaries: [243, 244, 245, 249, 250, 251],
  gyms: [
    { name: 'Violet Soar', abbr: 'VIO', city: 'Violet City', color: '#8f7fd9', color2: '#1e1838', leader: 'Falkner', types: ['Flying'], boost: 4, gym: 1, badge: 'Zephyr', star: 169 },
    { name: 'Azalea Swarm', abbr: 'AZA', city: 'Azalea Town', color: '#8fb83a', color2: '#223010', leader: 'Bugsy', types: ['Bug'], boost: 8, gym: 2, badge: 'Hive', star: 212 },
    { name: 'Goldenrod Pride', abbr: 'GOL', city: 'Goldenrod City', color: '#e8b923', color2: '#3a2c06', leader: 'Whitney', types: ['Normal'], boost: 10, gym: 3, badge: 'Plain', star: 143 },
    { name: 'Ecruteak Specters', abbr: 'ECR', city: 'Ecruteak City', color: '#6c4fa3', color2: '#1b1230', leader: 'Morty', types: ['Ghost'], boost: 9, gym: 4, badge: 'Fog', star: 94 },
    { name: 'Cianwood Crushers', abbr: 'CIA', city: 'Cianwood City', color: '#c0603a', color2: '#33170c', leader: 'Chuck', types: ['Fighting'], boost: 11, gym: 5, badge: 'Storm', star: 214 },
    { name: 'Olivine Irons', abbr: 'OLI', city: 'Olivine City', color: '#9aa6b2', color2: '#22282e', leader: 'Jasmine', types: ['Steel'], boost: 13, gym: 6, badge: 'Mineral', star: 208 },
    { name: 'Mahogany Frost', abbr: 'MAH', city: 'Mahogany Town', color: '#7fd0e8', color2: '#0e2a33', leader: 'Pryce', types: ['Ice'], boost: 12, gym: 7, badge: 'Glacier', star: 3 },
    { name: 'Blackthorn Dragons', abbr: 'BLK', city: 'Blackthorn City', color: '#3d6fd8', color2: '#0f1a3a', leader: 'Clair', types: ['Dragon'], boost: 11, gym: 8, badge: 'Rising', star: 149 },
  ],
  finale: { name: 'Johto Elite', abbr: 'JOH', city: 'Indigo Plateau', title: 'Johto Elite Four & Champion Lance', color: '#b8323c', color2: '#2a0b0e',
    leader: 'Will · Koga · Bruno · Karen · Champion Lance', types: ['Psychic', 'Poison', 'Fighting', 'Dark', 'Dragon'], boost: 12, elite: true, star: 248 },
};

/**
 * Hoenn (see Johto's comment). Steven keeps Metagross, so Tate & Liza's star is Espeon.
 */
export const HOENN: RegionDef = {
  id: 'hoenn',
  index: 2,
  name: 'Hoenn',
  generation: 3,
  dex: [252, 386],
  legendaries: [377, 378, 379, 380, 381, 382, 383, 384, 385, 386],
  // The fourteen Hoenn Pokémon hand-tuned before the region existed.
  open: [254, 257, 260, 282, 303, 310, 350, 373, 376, 380, 381, 382, 383, 384],
  gyms: [
    { name: 'Rustboro Stones', abbr: 'RUS', city: 'Rustboro City', color: '#b08d57', color2: '#2e2414', leader: 'Roxanne', types: ['Rock'], boost: 5, gym: 1, badge: 'Stone', star: 306 },
    { name: 'Dewford Breakers', abbr: 'DEW', city: 'Dewford Town', color: '#d0703a', color2: '#35180a', leader: 'Brawly', types: ['Fighting'], boost: 6, gym: 2, badge: 'Knuckle', star: 297 },
    { name: 'Mauville Dynamos', abbr: 'MAU', city: 'Mauville City', color: '#f5c518', color2: '#3a2f06', leader: 'Wattson', types: ['Electric'], boost: 9, gym: 3, badge: 'Dynamo', star: 310 },
    { name: 'Lavaridge Flames', abbr: 'LAV', city: 'Lavaridge Town', color: '#e2492f', color2: '#3a120b', leader: 'Flannery', types: ['Fire'], boost: 7, gym: 4, badge: 'Heat', star: 6 },
    { name: 'Petalburg Balance', abbr: 'PET', city: 'Petalburg City', color: '#a8a77a', color2: '#2a2a1c', leader: 'Norman', types: ['Normal'], boost: 11, gym: 5, badge: 'Balance', star: 289 },
    { name: 'Fortree Feathers', abbr: 'FOR', city: 'Fortree City', color: '#6fb7e8', color2: '#0f2a3a', leader: 'Winona', types: ['Flying'], boost: 11, gym: 6, badge: 'Feather', star: 373 },
    { name: 'Mossdeep Minds', abbr: 'MOS', city: 'Mossdeep City', color: '#e05a9c', color2: '#3a1026', leader: 'Tate & Liza', types: ['Psychic'], boost: 12, gym: 7, badge: 'Mind', star: 196 },
    { name: 'Sootopolis Rain', abbr: 'SOO', city: 'Sootopolis City', color: '#2f78d0', color2: '#0c1e38', leader: 'Juan', types: ['Water'], boost: 12, gym: 8, badge: 'Rain', star: 121 },
  ],
  finale: { name: 'Hoenn Elite', abbr: 'EVR', city: 'Ever Grande City', title: 'Hoenn Elite Four & Champion Steven', color: '#5b7fa6', color2: '#141f2c',
    leader: 'Sidney · Phoebe · Glacia · Drake · Champion Steven', types: ['Dark', 'Ghost', 'Ice', 'Dragon', 'Steel'], boost: 13, elite: true, star: 376 },
};

/**
 * Sinnoh (see Johto's comment). Maylene keeps Lucario, so Byron's star is his Steelix.
 */
export const SINNOH: RegionDef = {
  id: 'sinnoh',
  index: 3,
  name: 'Sinnoh',
  generation: 4,
  dex: [387, 493],
  // Phione (489) is not in the game data.
  legendaries: [480, 481, 482, 483, 484, 485, 486, 487, 488, 490, 491, 492, 493],
  // The fifteen Sinnoh Pokémon hand-tuned before the region existed.
  open: [392, 405, 437, 445, 448, 454, 461, 462, 464, 465, 466, 468, 470, 473, 475],
  gyms: [
    { name: 'Oreburgh Miners', abbr: 'ORE', city: 'Oreburgh City', color: '#8a8f99', color2: '#22252b', leader: 'Roark', types: ['Rock'], boost: 7, gym: 1, badge: 'Coal', star: 464 },
    { name: 'Eterna Blooms', abbr: 'ETE', city: 'Eterna City', color: '#5fb05a', color2: '#143018', leader: 'Gardenia', types: ['Grass'], boost: 5, gym: 2, badge: 'Forest', star: 465 },
    { name: 'Veilstone Brawlers', abbr: 'VEI', city: 'Veilstone City', color: '#c8553d', color2: '#34120b', leader: 'Maylene', types: ['Fighting'], boost: 8, gym: 3, badge: 'Cobble', star: 448 },
    { name: 'Pastoria Marshes', abbr: 'PAS', city: 'Pastoria City', color: '#3f9bd6', color2: '#0d2a40', leader: 'Crasher Wake', types: ['Water'], boost: 10, gym: 4, badge: 'Fen', star: 419 },
    { name: 'Hearthome Phantoms', abbr: 'HEA', city: 'Hearthome City', color: '#8a5ec4', color2: '#22123a', leader: 'Fantina', types: ['Ghost'], boost: 12, gym: 5, badge: 'Relic', star: 429 },
    { name: 'Canalave Anchors', abbr: 'CAN', city: 'Canalave City', color: '#7d8fa3', color2: '#1a222b', leader: 'Byron', types: ['Steel'], boost: 13, gym: 6, badge: 'Mine', star: 208 },
    { name: 'Snowpoint Blizzards', abbr: 'SNO', city: 'Snowpoint City', color: '#9fdcf2', color2: '#10303d', leader: 'Candice', types: ['Ice'], boost: 11, gym: 7, badge: 'Icicle', star: 461 },
    { name: 'Sunyshore Voltage', abbr: 'SUN', city: 'Sunyshore City', color: '#f2cf2f', color2: '#3a3006', leader: 'Volkner', types: ['Electric'], boost: 12, gym: 8, badge: 'Beacon', star: 466 },
  ],
  // Cynthia's Garchomp leads.
  finale: { name: 'Sinnoh Elite', abbr: 'SNL', city: 'Sinnoh League', title: 'Sinnoh Elite Four & Champion Cynthia', color: '#6a5acd', color2: '#16123a',
    leader: 'Aaron · Bertha · Flint · Lucian · Champion Cynthia', types: ['Bug', 'Ground', 'Fire', 'Psychic', 'Dragon'], boost: 14, elite: true, star: 445 },
};

/**
 * Unova (see Johto's comment). Fixed rosters of ten, mostly Gen 5 with a few older on-type stars, each team's star first.
 * The Gen 5 cards the gyms field are rated in `gymRatings.ts` (gym-only: the draft and your team use the base cards).
 * Against the 91 OVR test team the nine play at 96, 96, 97, 99, 101, 103, 106, 107 and 109 (the Elite): one step above Sinnoh.
 * Striaton's three leaders share one gym, so its types are Grass, Fire and Water. Opelucid's Reshiram is the gym's
 * legendary; Zekrom, Keldeo and Victini go to the Elite.
 */
export const UNOVA: RegionDef = {
  id: 'unova',
  index: 4,
  name: 'Unova',
  generation: 5,
  dex: [494, 649],
  lateFreeAgents: true,
  legendaries: [494, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649],
  // The nine Unova Pokémon hand-tuned before the region existed (Excadrill, Conkeldurr, Krookodile, Zoroark, Chandelure,
  // Haxorus, Braviary, Hydreigon, Volcarona).
  open: [530, 534, 553, 571, 609, 612, 628, 635, 637],
  gyms: [
    { name: 'Striaton Trio', abbr: 'STR', city: 'Striaton City', color: '#58b870', color2: '#12301c', leader: 'Cilan · Chili · Cress', types: ['Grass', 'Fire', 'Water'], boost: 9, gym: 1, badge: 'Trio', star: 500 },
    { name: 'Nacrene Curators', abbr: 'NAC', city: 'Nacrene City', color: '#c7b497', color2: '#2d281e', leader: 'Lenora', types: ['Normal'], boost: 11, gym: 2, badge: 'Basic', star: 628 },
    { name: 'Castelia Skyline', abbr: 'CAS', city: 'Castelia City', color: '#b4cf3c', color2: '#2a3310', leader: 'Burgh', types: ['Bug'], boost: 9, gym: 3, badge: 'Insect', star: 617 },
    { name: 'Nimbasa Spotlights', abbr: 'NIM', city: 'Nimbasa City', color: '#f4b83a', color2: '#3b2a08', leader: 'Elesa', types: ['Electric'], boost: 10, gym: 4, badge: 'Bolt', star: 642 },
    { name: 'Driftveil Dredgers', abbr: 'DRF', city: 'Driftveil City', color: '#c29a5c', color2: '#33240f', leader: 'Clay', types: ['Ground'], boost: 12, gym: 5, badge: 'Quake', star: 645 },
    { name: 'Mistralton Jets', abbr: 'MST', city: 'Mistralton City', color: '#4f8fe0', color2: '#0e2645', leader: 'Skyla', types: ['Flying'], boost: 13, gym: 6, badge: 'Jet', star: 641 },
    { name: 'Icirrus Floes', abbr: 'ICI', city: 'Icirrus City', color: '#c3d4ff', color2: '#1c2347', leader: 'Brycen', types: ['Ice'], boost: 16, gym: 7, badge: 'Freeze', star: 646 },
    { name: 'Opelucid Wyrms', abbr: 'OPE', city: 'Opelucid City', color: '#8a46d6', color2: '#210f40', leader: 'Drayden', types: ['Dragon'], boost: 16, gym: 8, badge: 'Legend', star: 612 },
  ],
  // Hydreigon leads, with Zekrom, Keldeo and Victini as the three legendaries.
  finale: { name: 'Unova Elite', abbr: 'UNL', city: 'Unova League', title: 'Unova Elite Four & Champion Iris', color: '#2f9aa0', color2: '#0b2a2c',
    leader: 'Shauntal · Marshal · Grimsley · Caitlin · Champion Iris', types: ['Ghost', 'Fighting', 'Dark', 'Psychic', 'Dragon'], boost: 15, elite: true, star: 635 },
};

/**
 * Kalos (see Johto's comment). Fixed rosters of ten, each team's star first, mostly Gen 6 with older on-type Pokémon where
 * Kalos is thin (it has only three Bug types, for one). The Gen 6 cards the gyms field are rated in `gymRatings.ts`
 * (gym-only: the draft and your team use the base cards). Against the 91 OVR test team the nine play at 97, 97, 98, 100,
 * 102, 104, 107, 108 and 110 (the Elite): one step above Unova. Diancie is Grant's, Xerneas Valerie's, Hoopa Olympia's,
 * and Zygarde and Volcanion go to the Elite. Yveltal is on no team (no Kalos gym or Elite type matches it).
 */
export const KALOS: RegionDef = {
  id: 'kalos',
  index: 5,
  name: 'Kalos',
  generation: 6,
  dex: [650, 721],
  lateFreeAgents: true,
  legendaries: [716, 717, 718, 719, 720, 721],
  // Tyrantrum was in the game before the region existed.
  open: [697],
  gyms: [
    { name: 'Santalune Flutter', abbr: 'SNT', city: 'Santalune City', color: '#9ac43c', color2: '#22300c', leader: 'Viola', types: ['Bug'], boost: 10, gym: 1, badge: 'Bug', star: 666 },
    { name: 'Cyllage Cliffs', abbr: 'CYL', city: 'Cyllage City', color: '#b5765a', color2: '#2f1a12', leader: 'Grant', types: ['Rock'], boost: 11, gym: 2, badge: 'Cliff', star: 697 },
    { name: 'Shalour Rumblers', abbr: 'SHA', city: 'Shalour City', color: '#e0653a', color2: '#38160a', leader: 'Korrina', types: ['Fighting'], boost: 12, gym: 3, badge: 'Rumble', star: 448 },
    { name: 'Coumarine Groves', abbr: 'COU', city: 'Coumarine City', color: '#3fae6a', color2: '#0d2e1b', leader: 'Ramos', types: ['Grass'], boost: 10, gym: 4, badge: 'Plant', star: 652 },
    { name: 'Lumiose Circuit', abbr: 'LUM', city: 'Lumiose City', color: '#ffd23e', color2: '#3b2f04', leader: 'Clemont', types: ['Electric'], boost: 11, gym: 5, badge: 'Voltage', star: 695 },
    { name: 'Laverre Charms', abbr: 'LVR', city: 'Laverre City', color: '#ef8fc4', color2: '#3d142c', leader: 'Valerie', types: ['Fairy'], boost: 12, gym: 6, badge: 'Fairy', star: 700 },
    { name: 'Anistar Oracles', abbr: 'ANI', city: 'Anistar City', color: '#9b6fe0', color2: '#21123d', leader: 'Olympia', types: ['Psychic'], boost: 15, gym: 7, badge: 'Psychic', star: 678 },
    { name: 'Snowbelle Glaciers', abbr: 'SNB', city: 'Snowbelle City', color: '#a8e6f0', color2: '#11343b', leader: 'Wulfric', types: ['Ice'], boost: 15, gym: 8, badge: 'Iceberg', star: 713 },
  ],
  // Diantha's Gardevoir leads.
  finale: { name: 'Kalos Elite', abbr: 'KAL', city: 'Kalos League', title: 'Kalos Elite Four & Champion Diantha', color: '#3552c8', color2: '#0c1439',
    leader: 'Malva · Siebold · Wikstrom · Drasna · Champion Diantha', types: ['Fire', 'Water', 'Steel', 'Dragon', 'Fairy'], boost: 15, elite: true, star: 282 },
};

/**
 * Alola (see Johto's comment). Fixed rosters of ten, each team's star first, mostly Gen 7 with older on-type Pokémon where
 * Alola is thin (Dark and Ground, for one). The Gen 7 cards the gyms field are rated in `gymRatings.ts`
 * (gym-only: the draft and your team use the base cards). Against the 91 OVR test team the nine play at 98, 98, 99, 101,
 * 103, 105, 108, 109 and 111 (the Elite): one step above Kalos. Tapu Fini is Lana's, Tapu Bulu Mallow's, Tapu Koko
 * Sophocles's, Lunala Acerola's, and Solgaleo goes to the Elite. Tapu Lele and Necrozma are on no team.
 */
export const ALOLA: RegionDef = {
  id: 'alola',
  index: 6,
  name: 'Alola',
  generation: 7,
  dex: [722, 809],
  lateFreeAgents: true,
  legendaries: [785, 786, 787, 788, 789, 790, 791, 792, 793, 794, 795, 796, 797, 798, 799, 800, 801, 802, 803, 804, 805, 806, 807, 808, 809],
  gyms: [
    { name: 'Iki Normals', abbr: 'IKI', city: 'Iki Town', color: '#c8c0a8', color2: '#2c281c', leader: 'Ilima', types: ['Normal'], boost: 11, gym: 1, badge: 'Normalium', star: 773 },
    { name: 'Brooklet Tides', abbr: 'BRK', city: 'Brooklet Hill', color: '#3d8fd6', color2: '#0c2740', leader: 'Lana', types: ['Water'], boost: 10, gym: 2, badge: 'Waterium', star: 730 },
    { name: 'Wela Flames', abbr: 'WEL', city: 'Wela Volcano Park', color: '#e2582c', color2: '#3a1208', leader: 'Kiawe', types: ['Fire'], boost: 10, gym: 3, badge: 'Firium', star: 776 },
    { name: 'Lush Blooms', abbr: 'LSH', city: 'Lush Jungle', color: '#3fae6a', color2: '#0d2e1b', leader: 'Mallow', types: ['Grass'], boost: 11, gym: 4, badge: 'Grassium', star: 787 },
    { name: 'Hokulani Sparks', abbr: 'HOK', city: 'Mount Hokulani', color: '#f0c830', color2: '#3a3006', leader: 'Sophocles', types: ['Electric'], boost: 12, gym: 5, badge: 'Electrium', star: 785 },
    { name: 'Aether Phantoms', abbr: 'AET', city: 'Aether House', color: '#7a5cb8', color2: '#1c1233', leader: 'Acerola', types: ['Ghost'], boost: 13, gym: 6, badge: 'Ghostium', star: 778 },
    { name: 'Malie Shadows', abbr: 'MAL', city: 'Malie City', color: '#4a4458', color2: '#14121a', leader: 'Nanu', types: ['Dark'], boost: 17, gym: 7, badge: 'Darkinium', star: 799 },
    { name: 'Poni Quakes', abbr: 'PON', city: 'Vast Poni Canyon', color: '#c29a5c', color2: '#33240f', leader: 'Hapu', types: ['Ground'], boost: 17, gym: 8, badge: 'Groundium', star: 750 },
  ],
  // Kukui's Incineroar leads.
  finale: { name: 'Alola Elite', abbr: 'ALO', city: 'Alola League', title: 'Alola Elite Four & Champion Kukui', color: '#e07a2f', color2: '#3a1c08',
    leader: 'Hala · Olivia · Kahili · Molayne · Champion Kukui', types: ['Fighting', 'Rock', 'Flying', 'Steel', 'Fire'], boost: 16, elite: true, star: 727 },
};

/** Every region, in unlock order. */
export const REGIONS: RegionDef[] = [KANTO, JOHTO, HOENN, SINNOH, UNOVA, KALOS, ALOLA];

export const regionById = (id: unknown): RegionDef | undefined => REGIONS.find((r) => r.id === id);

/** A region's nine CPU teams: the gyms in badge order, then the final opponent. */
export const regionTeams = (r: RegionDef): RegionTeam[] => [...r.gyms, r.finale];

/** The region after `r`, if any. */
export const nextRegion = (r: RegionDef): RegionDef | undefined => REGIONS.find((x) => x.index === r.index + 1);

/** Region ids whose Pokémon a franchise may draft and sign: the first region plus every unlocked one. */
export const openRegionIds = (unlocked: readonly string[] = []): string[] =>
  REGIONS.filter((r) => r.index === 0 || unlocked.indexOf(r.id) >= 0).map((r) => r.id);

/** The Gen 5, Gen 6 and Gen 7 Pokémon added to the game after Sinnoh: each inclusive dex range, less the ones already in it. */
const HELD: readonly { range: readonly [number, number]; except: readonly number[] }[] = [
  // The nine Gen 5 Pokémon that were hand-tuned and in every franchise pool before the rest of Gen 5 was added.
  { range: [494, 649], except: [530, 534, 553, 571, 609, 612, 628, 635, 637] },
  // Tyrantrum, likewise.
  { range: [650, 721], except: [697] },
  // No Gen 7 Pokémon was in the franchise pool before Alola.
  { range: [722, 809], except: [] },
];

/**
 * Whether `dex` is one of the Gen 5, Gen 6 or Gen 7 Pokémon added after Sinnoh. A new franchise leaves them out of its starting
 * free agents (the way a locked region's Pokémon are otherwise seeded there), so a franchise whose league never reaches
 * Unova, Kalos or Alola is exactly what it was before them; `enterRegion` adds them when the league enters their region
 * (`RegionDef.lateFreeAgents`). Whether a franchise may draft, sign or trade for them is `inPool`: the region's `dex`
 * range and `open` list, like Sinnoh's.
 */
export const isHeldBack = (dex: number): boolean =>
  HELD.some(({ range, except }) => dex >= range[0] && dex <= range[1] && !except.includes(dex));

/**
 * Whether a franchise may pick up `dex`, given its open regions (`openRegionIds`). Only the dex ranges of locked
 * regions are held back, less each region's `open` list; Pokémon from outside every region range stay available
 * as they always have.
 */
export function inPool(dex: number, open: readonly string[]): boolean {
  return !REGIONS.some((r) => open.indexOf(r.id) < 0 && dex >= r.dex[0] && dex <= r.dex[1] && !(r.open ?? []).includes(dex));
}

/**
 * Dex numbers of later-gen Pokémon whose evolution family contains a Gen 1 (dex 1-151) member, built from `EVOLUTIONS`
 * in both directions (a baby like Pichu is in Pikachu's family). Mamoswine, Togekiss, Garchomp and the like have no
 * Gen 1 relative, so they are not here.
 */
const gen1FamilyDexes = (): ReadonlySet<number> => {
  const adj = new Map<number, Set<number>>();
  const link = (a: number, b: number) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };
  for (const [from, e] of Object.entries(EVOLUTIONS)) for (const to of e.to) link(Number(from), to);
  const out = new Set<number>();
  const seen = new Set<number>();
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const fam = [start];
    seen.add(start);
    for (let i = 0; i < fam.length; i++) for (const n of adj.get(fam[i])!) if (!seen.has(n)) { seen.add(n); fam.push(n); }
    if (fam.some((d) => d <= KANTO.dex[1])) for (const d of fam) out.add(d);
  }
  return out;
};
let familyCache: ReadonlySet<number> | undefined;

/** Whether `dex` is a later-gen Pokémon in a Gen 1 evolution family (Scizor, Steelix, Blissey, Pichu, ...). */
export const isGen1FamilyDex = (dex: number): boolean => dex > KANTO.dex[1] && (familyCache ??= gen1FamilyDexes()).has(dex);

/**
 * Kanto's CPU teams (the eight gyms and the Indigo Elite) draft Gen 1 plus later-gen Pokémon in a Gen 1 evolution
 * family, whatever the user's pool holds (including the Hoenn/Sinnoh `open` exceptions). This is only a CPU rule: the
 * user's draft, free agents and trades use `poolMons`.
 */
export const isKantoCpuMon = (m: Pick<Mon, 'dex'>): boolean => (m.dex >= KANTO.dex[0] && m.dex <= KANTO.dex[1]) || isGen1FamilyDex(m.dex);

/**
 * Extra boost for the nine Kanto CPU teams (gyms in badge order, then the Elite) when the league returns to Kanto after a
 * Alola title. The user's roster then holds later-gen Pokémon, so the same Kanto fives need a little more to feel the
 * same. Fixed per slot, added in `bringBackKanto`; a new franchise does not use it.
 */
export const KANTO_RETURN_BUMP: readonly number[] = [1, 1, 2, 2, 2, 2, 1, 2, 2];

/** The franchise draft pool. `open` missing means no limit (Quick Play, Season Draft and drafts saved before regions). */
export const poolMons = (open?: readonly string[]): Mon[] => (open ? POKEMON.filter((m) => inPool(m.dex, open)) : [...POKEMON]);
