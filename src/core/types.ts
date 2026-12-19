// ---------- Item definitions ----------
export type Cat =
  | 'weapon' | 'melee' | 'ammo' | 'armor' | 'helmet' | 'rig' | 'backpack' | 'secure'
  | 'med' | 'food' | 'throw' | 'barter' | 'valuable' | 'key' | 'quest' | 'money' | 'special';

export type Rarity = 0 | 1 | 2 | 3 | 4;
export type Caliber = '9mm' | '45' | '556' | '762' | '12g' | '308';
export type WeaponKind = 'pistol' | 'revolver' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'lmg';

export interface WeaponStats {
  kind: WeaponKind;
  slot: 'primary' | 'secondary';
  caliber: Caliber;
  dmg: number;        // base damage per bullet/pellet
  rpm: number;
  mag: number;
  spread: number;     // degrees
  range: number;      // tiles
  auto: boolean;
  pellets?: number;
  reload: number;     // seconds
  noise: number;      // tiles
  recoil: number;     // extra spread per shot, degrees
}
export interface MeleeStats { dmg: number; rate: number; reach: number; bleed: number }
export interface AmmoStats { caliber: Caliber; dmg: number; pen: number }
export interface ArmorStats { cls: number; dur: number; speed: number }
export interface ContainerStats { w: number; h: number }
export interface MedStats {
  heal: number; uses: number; time: number;
  bleed?: boolean; fracture?: boolean; pain?: number; regen?: number; speed?: number;
}
export interface FoodStats { energy: number; water: number; time: number; heal?: number }
export interface ThrowStats { kind: 'frag' | 'fire' | 'noise'; dmg: number; radius: number; fuse: number }

export interface ItemDef {
  id: string;
  name: string;
  desc: string;
  cat: Cat;
  w: number;
  h: number;
  kg: number;
  price: number;
  rarity: Rarity;
  icon: string;
  stack?: number;
  weapon?: WeaponStats;
  melee?: MeleeStats;
  ammo?: AmmoStats;
  armor?: ArmorStats;
  container?: ContainerStats;
  med?: MedStats;
  food?: FoodStats;
  throw?: ThrowStats;
  keyFor?: string;
  tags?: string[];
}

// ---------- Item instances & grids ----------
export interface Item {
  uid: string;
  id: string;
  n: number;          // stack count
  dur?: number;       // armor durability
  mag?: number;       // rounds loaded
  ammo?: string;      // loaded ammo id
  uses?: number;      // med / key uses left
  grid?: GridData;    // for rigs/backpacks/secure containers
  fir?: boolean;      // found in raid
}
export interface Placed { item: Item; x: number; y: number; r: boolean }
export interface GridData { w: number; h: number; items: Placed[] }

export type GearSlot = 'primary' | 'secondary' | 'melee' | 'helmet' | 'armor' | 'rig' | 'backpack' | 'secure';
export const GEAR_SLOTS: GearSlot[] = ['primary', 'secondary', 'melee', 'helmet', 'armor', 'rig', 'backpack', 'secure'];

// ---------- Profile ----------
export interface QuestState { state: 'active' | 'done' | 'claimed'; progress: number[] }
export interface CraftJob { station: string; recipe: string; endsAt: number }

export interface Profile {
  version: number;
  money: number;
  level: number;
  xp: number;
  stash: GridData;
  gear: Partial<Record<GearSlot, Item>>;
  pockets: GridData;
  traders: Record<string, { rep: number; spent: number }>;
  quests: Record<string, QuestState>;
  hideout: Record<string, number>;
  crafts: CraftJob[];
  passive: Record<string, number>;   // station id -> last collected timestamp
  stats: Record<string, number>;
  helpAt: number;
  settings: { sound: boolean; aimAssist: boolean; damageNumbers: boolean };
  seenIntro: boolean;
  log: string[];
}
