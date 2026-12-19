// Locations, traders, quests, hideout stations and crafting recipes.

export type ZType = 'walker' | 'runner' | 'brute' | 'spitter';

export interface LocationDef {
  id: string; name: string; desc: string; tier: number; minLevel: number;
  size: [number, number]; time: number; style: 'suburb' | 'industrial' | 'city';
  zombies: number; zmix: Partial<Record<ZType, number>>; bandits: number; boss?: boolean;
  dark: number; color: string;
}

export const LOCATIONS: LocationDef[] = [
  {
    id: 'suburb', name: 'Посёлок «Тихие Сосны»', tier: 0, minLevel: 1, size: [96, 72], time: 14 * 60, style: 'suburb',
    desc: 'Дачный посёлок у трассы. Медленные зомби, редкие мародёры, много бытового хлама. Хорошее место для новичка.',
    zombies: 30, zmix: { walker: 10, runner: 1.5 }, bandits: 3, dark: 0.62, color: '#4a6b3a',
  },
  {
    id: 'industrial', name: 'Промзона «Восход»', tier: 1, minLevel: 4, size: [112, 84], time: 16 * 60, style: 'industrial',
    desc: 'Склады, цеха и гаражи. Быстрые заражённые, банды мародёров, запертый склад. Инструменты и электроника.',
    zombies: 42, zmix: { walker: 7, runner: 4, brute: 0.6, spitter: 0.8 }, bandits: 6, dark: 0.68, color: '#6b5a3a',
  },
  {
    id: 'city', name: 'Карантинный центр', tier: 2, minLevel: 8, size: [124, 100], time: 18 * 60, style: 'city',
    desc: 'Эпицентр заражения. Орды, громилы, плевуны и банда Мясника. Армейские ящики и лучший лут.',
    zombies: 62, zmix: { walker: 6, runner: 4, brute: 1.6, spitter: 1.6 }, bandits: 8, boss: true, dark: 0.74, color: '#6b3a3a',
  },
];
export const locById = (id: string) => LOCATIONS.find(l => l.id === id)!;

// ---------------- Traders ----------------
export interface TraderDef {
  id: string; name: string; title: string; icon: string; desc: string;
  buyRate: Record<string, number>; defaultRate: number;
  stock: { id: string; lvl: number; n?: number }[];
}
export const TRADER_LEVELS = [
  { rep: 0, plv: 1 },
  { rep: 0.2, plv: 4 },
  { rep: 0.5, plv: 9 },
];

export const TRADERS: TraderDef[] = [
  {
    id: 'old', name: 'Дед Митяй', title: 'Барахольщик', icon: '👴',
    desc: 'Скупает всё, что блестит, гремит и пахнет. Знает каждую тропу вокруг убежища.',
    defaultRate: 0.45, buyRate: { barter: 0.55, valuable: 0.5 },
    stock: [
      { id: 'food_crackers', lvl: 1 }, { id: 'food_rusk', lvl: 1 }, { id: 'drink_water', lvl: 1 }, { id: 'food_stew', lvl: 1 },
      { id: 'knife_kitchen', lvl: 1 }, { id: 'crowbar', lvl: 1 }, { id: 'bag_plastic', lvl: 1 }, { id: 'bp_school', lvl: 1 },
      { id: 'rig_belt', lvl: 1 }, { id: 'thr_firecracker', lvl: 1 }, { id: 'b_tape', lvl: 1 }, { id: 'b_nails', lvl: 1 },
      { id: 'b_planks', lvl: 1 }, { id: 'b_matches', lvl: 1 }, { id: 'b_cloth', lvl: 1 }, { id: 'helmet_hard', lvl: 1 },
      { id: 'jacket_leather', lvl: 1 }, { id: 'armor_tires', lvl: 1 },
      { id: 'bp_tourist', lvl: 2 }, { id: 'bp_duffel', lvl: 2 }, { id: 'rig_hunter', lvl: 2 }, { id: 'machete', lvl: 2 },
      { id: 'b_gas', lvl: 2 }, { id: 'b_seeds', lvl: 2 }, { id: 'thr_molotov', lvl: 2 }, { id: 'shovel', lvl: 2 },
      { id: 'b_fuel', lvl: 3 }, { id: 'fire_axe', lvl: 3 }, { id: 'bp_army', lvl: 3 }, { id: 'key_warehouse', lvl: 3 }, { id: 'flare', lvl: 3 },
    ],
  },
  {
    id: 'doc', name: 'Доктор Вера', title: 'Медик', icon: '👩‍⚕️',
    desc: 'Бывший хирург районной больницы. Лечит, торгует лекарствами и ищет лекарство от заразы.',
    defaultRate: 0.4, buyRate: { med: 0.65, food: 0.6, quest: 0.5 },
    stock: [
      { id: 'med_bandage', lvl: 1 }, { id: 'med_iodine', lvl: 1 }, { id: 'med_splint', lvl: 1 }, { id: 'med_car', lvl: 1 },
      { id: 'med_painkill', lvl: 1 }, { id: 'drink_soda', lvl: 1 }, { id: 'food_canfish', lvl: 1 },
      { id: 'med_tourniquet', lvl: 2 }, { id: 'med_ifak', lvl: 2 }, { id: 'med_antibio', lvl: 2 }, { id: 'food_mre', lvl: 2 },
      { id: 'drink_energy', lvl: 2 }, { id: 'food_honey', lvl: 2 }, { id: 'key_pharmacy', lvl: 2 },
      { id: 'med_army', lvl: 3 }, { id: 'med_surgery', lvl: 3 }, { id: 'stim_rush', lvl: 3 }, { id: 'stim_regen', lvl: 3 },
    ],
  },
  {
    id: 'gun', name: 'Оружейник Сава', title: 'Оружие и броня', icon: '🧔',
    desc: 'Бывший прапорщик. Держит склад оружия и не задаёт лишних вопросов, если платишь.',
    defaultRate: 0.38, buyRate: { weapon: 0.6, ammo: 0.6, armor: 0.6, helmet: 0.6, rig: 0.55, throw: 0.55 },
    stock: [
      { id: 'pistol_hornet', lvl: 1 }, { id: 'shotgun_double', lvl: 1 }, { id: 'ammo_9_fmj', lvl: 1 }, { id: 'ammo_12_buck', lvl: 1 },
      { id: 'ammo_45_fmj', lvl: 1 }, { id: 'pistol_compact', lvl: 1 }, { id: 'armor_police', lvl: 1 }, { id: 'helmet_moto', lvl: 1 },
      { id: 'shotgun_farmer', lvl: 1 }, { id: 'smg_wasp', lvl: 1 }, { id: 'thr_pipe', lvl: 1 }, { id: 'rifle_taiga', lvl: 1 },
      { id: 'ammo_308_fmj', lvl: 1 },
      { id: 'smg_tramp', lvl: 2 }, { id: 'ar_scout', lvl: 2 }, { id: 'ar_ural', lvl: 2 }, { id: 'ammo_556_fmj', lvl: 2 },
      { id: 'ammo_762_fmj', lvl: 2 }, { id: 'ammo_9_ap', lvl: 2 }, { id: 'ammo_12_slug', lvl: 2 }, { id: 'ammo_45_ap', lvl: 2 },
      { id: 'armor_plate', lvl: 2 }, { id: 'helmet_army', lvl: 2 }, { id: 'rig_tactical', lvl: 2 }, { id: 'revolver_bison', lvl: 2 },
      { id: 'thr_frag', lvl: 2 }, { id: 'pistol_auto', lvl: 2 },
      { id: 'dmr_falcon', lvl: 3 }, { id: 'shotgun_thunder', lvl: 3 }, { id: 'ammo_556_ap', lvl: 3 }, { id: 'ammo_762_ap', lvl: 3 },
      { id: 'ammo_308_ap', lvl: 3 }, { id: 'ammo_12_flech', lvl: 3 }, { id: 'armor_assault', lvl: 3 }, { id: 'helmet_tac', lvl: 3 },
      { id: 'rig_assault', lvl: 3 }, { id: 'key_police', lvl: 3 },
    ],
  },
];
export const traderById = (id: string) => TRADERS.find(t => t.id === id)!;

// ---------------- Quests ----------------
export type Objective =
  | { t: 'kill'; target: 'any' | ZType | 'bandit' | 'boss'; n: number; loc?: string; text: string }
  | { t: 'extract'; n: number; loc?: string; text: string }
  | { t: 'hand'; id: string; n: number; text: string }
  | { t: 'find'; id: string; loc: string; text: string }
  | { t: 'level'; n: number; text: string }
  | { t: 'station'; station: string; lvl: number; text: string };

export interface QuestDef {
  id: string; trader: string; name: string; desc: string; req?: string[]; minLevel?: number;
  obj: Objective[];
  reward: { money?: number; xp?: number; rep?: number; items?: { id: string; n: number }[] };
}

export const QUESTS: QuestDef[] = [
  // --- Дед Митяй ---
  { id: 'old1', trader: 'old', name: 'Первая вылазка', desc: 'Сходи в «Тихие Сосны» и вернись живым. Просто вернись — это уже немало.',
    obj: [{ t: 'extract', n: 1, loc: 'suburb', text: 'Выжить и эвакуироваться: Тихие Сосны' }],
    reward: { money: 3000, xp: 300, rep: 0.05, items: [{ id: 'bp_school', n: 1 }, { id: 'med_bandage', n: 2 }] } },
  { id: 'old2', trader: 'old', name: 'Мусорщик', desc: 'Для ремонта крыши нужна мелочь. Принеси, сколько найдёшь.', req: ['old1'],
    obj: [{ t: 'hand', id: 'b_bolts', n: 2, text: 'Сдать болты' }, { t: 'hand', id: 'b_tape', n: 2, text: 'Сдать изоленту' }, { t: 'hand', id: 'b_wires', n: 1, text: 'Сдать провода' }],
    reward: { money: 6000, xp: 450, rep: 0.06, items: [{ id: 'rig_hunter', n: 1 }] } },
  { id: 'old3', trader: 'old', name: 'Санитарная зачистка', desc: 'Мертвецы лезут к нашей тропе. Проредим их.', req: ['old1'],
    obj: [{ t: 'kill', target: 'any', n: 15, loc: 'suburb', text: 'Убить зомби в Тихих Соснах' }],
    reward: { money: 8000, xp: 650, rep: 0.07, items: [{ id: 'thr_molotov', n: 2 }] } },
  { id: 'old4', trader: 'old', name: 'Медальон', desc: 'Женщина из нашего лагеря потеряла дочь. Говорят, её медальон видели в посёлке.', req: ['old2'],
    obj: [{ t: 'find', id: 'q_locket', loc: 'suburb', text: 'Найти медальон в Тихих Соснах и принести' }],
    reward: { money: 7000, xp: 700, rep: 0.08, items: [{ id: 'food_mre', n: 2 }] } },
  { id: 'old5', trader: 'old', name: 'Посылка', desc: 'Наш механик оставил коробку в промзоне, когда за ним погнались. Принеси её.', req: ['old3'], minLevel: 4,
    obj: [{ t: 'find', id: 'q_parcel', loc: 'industrial', text: 'Найти посылку в промзоне и принести' }],
    reward: { money: 14000, xp: 1200, rep: 0.1, items: [{ id: 'key_warehouse', n: 1 }] } },
  { id: 'old6', trader: 'old', name: 'Топливный кризис', desc: 'Без бензина генератор встанет. А без генератора — встанем мы.', req: ['old5'],
    obj: [{ t: 'hand', id: 'b_fuel', n: 2, text: 'Сдать канистры бензина' }],
    reward: { money: 24000, xp: 1600, rep: 0.12, items: [{ id: 'bp_army', n: 1 }] } },

  // --- Доктор Вера ---
  { id: 'doc1', trader: 'doc', name: 'Аптечка первой помощи', desc: 'У меня кончаются бинты. Помоги — и я помогу тебе.',
    obj: [{ t: 'hand', id: 'med_bandage', n: 2, text: 'Сдать бинты' }, { t: 'hand', id: 'b_cloth', n: 2, text: 'Сдать ткань' }],
    reward: { money: 4000, xp: 350, rep: 0.06, items: [{ id: 'med_car', n: 2 }] } },
  { id: 'doc2', trader: 'doc', name: 'Записки врача', desc: 'Военный медик вёл журнал наблюдений. Он где-то в посёлке. Мне нужны эти записи.', req: ['doc1'],
    obj: [{ t: 'find', id: 'q_journal', loc: 'suburb', text: 'Найти журнал наблюдений и принести' }],
    reward: { money: 8000, xp: 800, rep: 0.08, items: [{ id: 'key_pharmacy', n: 1 }] } },
  { id: 'doc3', trader: 'doc', name: 'Бегуны', desc: 'Быстрые заражённые — новая мутация. Мне нужны данные о них. Убей нескольких.', req: ['doc2'], minLevel: 3,
    obj: [{ t: 'kill', target: 'runner', n: 8, text: 'Убить бегунов' }],
    reward: { money: 12000, xp: 1100, rep: 0.08, items: [{ id: 'med_ifak', n: 2 }] } },
  { id: 'doc4', trader: 'doc', name: 'Образцы', desc: 'В промзоне была передвижная лаборатория. Если образцы крови уцелели — это шанс.', req: ['doc3'], minLevel: 4,
    obj: [{ t: 'find', id: 'q_blood', loc: 'industrial', text: 'Найти образцы крови в промзоне и принести' }],
    reward: { money: 16000, xp: 1500, rep: 0.1, items: [{ id: 'stim_regen', n: 1 }] } },
  { id: 'doc5', trader: 'doc', name: 'Медснабжение', desc: 'Для лазарета нужно всё и сразу.', req: ['doc3'],
    obj: [{ t: 'hand', id: 'b_saline', n: 2, text: 'Сдать физраствор' }, { t: 'hand', id: 'b_syringe', n: 3, text: 'Сдать шприцы' }, { t: 'hand', id: 'b_alcohol', n: 1, text: 'Сдать спирт' }],
    reward: { money: 15000, xp: 1200, rep: 0.1, items: [{ id: 'med_surgery', n: 1 }] } },
  { id: 'doc6', trader: 'doc', name: 'Эпицентр', desc: 'В карантинном центре хранились данные о вирусе. Добудь диск — и, может быть, мы найдём лекарство.', req: ['doc4'], minLevel: 8,
    obj: [{ t: 'find', id: 'q_drive', loc: 'city', text: 'Найти жёсткий диск в карантинном центре и принести' }],
    reward: { money: 40000, xp: 3500, rep: 0.15, items: [{ id: 'secure_box', n: 1 }] } },

  // --- Оружейник Сава ---
  { id: 'gun1', trader: 'gun', name: 'Пристрелка', desc: 'Мародёры стали наглеть. Покажи им, кто тут главный.', minLevel: 2,
    obj: [{ t: 'kill', target: 'bandit', n: 3, text: 'Убить мародёров' }],
    reward: { money: 9000, xp: 800, rep: 0.08, items: [{ id: 'ammo_9_ap', n: 40 }] } },
  { id: 'gun2', trader: 'gun', name: 'Металл', desc: 'Мне нужен материал для ремонта стволов.', req: ['gun1'],
    obj: [{ t: 'hand', id: 'b_scrap', n: 3, text: 'Сдать металлолом' }, { t: 'hand', id: 'b_springs', n: 2, text: 'Сдать пружины' }],
    reward: { money: 7000, xp: 600, rep: 0.06, items: [{ id: 'armor_police', n: 1 }] } },
  { id: 'gun3', trader: 'gun', name: 'Связь', desc: 'Военные бросили в промзоне блок радиопередатчика. С ним мы услышим весь регион.', req: ['gun2'], minLevel: 4,
    obj: [{ t: 'find', id: 'q_radio_part', loc: 'industrial', text: 'Найти блок радиопередатчика и принести' }],
    reward: { money: 20000, xp: 1600, rep: 0.1, items: [{ id: 'ar_scout', n: 1 }, { id: 'ammo_556_fmj', n: 60 }] } },
  { id: 'gun4', trader: 'gun', name: 'Громилы', desc: 'Здоровенные твари. Пули их почти не берут. Проверим твою храбрость.', req: ['gun2'], minLevel: 5,
    obj: [{ t: 'kill', target: 'brute', n: 2, text: 'Убить громил' }],
    reward: { money: 18000, xp: 1500, rep: 0.08, items: [{ id: 'thr_frag', n: 3 }] } },
  { id: 'gun5', trader: 'gun', name: 'Мясник', desc: 'Главарь банды в карантинном центре. Он вырезал целый лагерь. Закончи это.', req: ['gun3'], minLevel: 8,
    obj: [{ t: 'kill', target: 'boss', n: 1, loc: 'city', text: 'Убить Мясника' }],
    reward: { money: 60000, xp: 5000, rep: 0.15, items: [{ id: 'sniper_polar', n: 1 }] } },
  { id: 'gun6', trader: 'gun', name: 'Ветеран', desc: 'Кто выходит из центра дважды — тот настоящий выживший.', req: ['gun4'], minLevel: 8,
    obj: [{ t: 'extract', n: 2, loc: 'city', text: 'Эвакуироваться из карантинного центра' }],
    reward: { money: 35000, xp: 3000, rep: 0.12, items: [{ id: 'armor_assault', n: 1 }] } },
  { id: 'gun7', trader: 'gun', name: 'Мастерская', desc: 'Без нормального верстака оружие не починить. Обустрой убежище.', req: ['gun1'],
    obj: [{ t: 'station', station: 'workbench', lvl: 2, text: 'Улучшить верстак до 2 уровня' }],
    reward: { money: 15000, xp: 1000, rep: 0.08, items: [{ id: 'b_gunpowder', n: 3 }] } },
];
export const questById = (id: string) => QUESTS.find(q => q.id === id)!;

// ---------------- Hideout ----------------
export interface StationLevel { money: number; items: { id: string; n: number }[]; req?: Record<string, number>; plv?: number; effect: string }
export interface StationDef { id: string; name: string; icon: string; desc: string; levels: StationLevel[] /* index 0 = level 1 */ }

export const STATIONS: StationDef[] = [
  { id: 'stash', name: 'Склад', icon: '📦', desc: 'Больше места для добычи.', levels: [
    { money: 0, items: [], effect: 'Схрон 10×14' },
    { money: 25000, items: [{ id: 'b_planks', n: 3 }, { id: 'b_nails', n: 3 }], effect: 'Схрон 10×22' },
    { money: 80000, items: [{ id: 'b_scrap', n: 4 }, { id: 'b_bolts', n: 4 }, { id: 'b_ducttape', n: 3 }], plv: 5, effect: 'Схрон 10×32' },
    { money: 220000, items: [{ id: 'b_scrap', n: 8 }, { id: 'b_bearing', n: 4 }, { id: 'b_drill', n: 1 }], plv: 10, effect: 'Схрон 10×44' },
  ] },
  { id: 'generator', name: 'Генератор', icon: '⚡', desc: 'Электричество открывает новые станции. Ускоряет крафт.', levels: [
    { money: 20000, items: [{ id: 'b_fuel', n: 1 }, { id: 'b_wires', n: 3 }, { id: 'b_sparkplug', n: 2 }], effect: 'Крафт быстрее на 15%' },
    { money: 70000, items: [{ id: 'b_car_battery', n: 1 }, { id: 'b_motor', n: 1 }, { id: 'b_copper', n: 3 }], plv: 6, effect: 'Крафт быстрее на 30%' },
  ] },
  { id: 'workbench', name: 'Верстак', icon: '🔧', desc: 'Патроны, взрывчатка, снаряжение.', levels: [
    { money: 6000, items: [{ id: 'b_planks', n: 2 }, { id: 'b_hammer', n: 1 }], effect: 'Простые рецепты' },
    { money: 30000, items: [{ id: 'b_drill', n: 1 }, { id: 'b_scrap', n: 3 }, { id: 'b_wires', n: 2 }], req: { generator: 1 }, effect: 'Винтовочные патроны, гранаты' },
    { money: 90000, items: [{ id: 'b_motor', n: 1 }, { id: 'b_gears', n: 4 }, { id: 'b_pcb', n: 2 }], req: { generator: 2 }, plv: 8, effect: 'Бронебойные патроны, рюкзаки, контейнеры' },
  ] },
  { id: 'medbay', name: 'Медпункт', icon: '🏥', desc: 'Лекарства и +ОЗ к здоровью.', levels: [
    { money: 8000, items: [{ id: 'b_gauze', n: 2 }, { id: 'b_alcohol', n: 1 }], effect: 'Бинты, шины, аптечки' },
    { money: 40000, items: [{ id: 'b_saline', n: 2 }, { id: 'b_syringe', n: 3 }], req: { generator: 1 }, effect: '+15 к макс. ОЗ, сложные лекарства' },
    { money: 120000, items: [{ id: 'b_chip', n: 1 }, { id: 'med_surgery', n: 1 }], req: { generator: 2 }, plv: 8, effect: '+30 к макс. ОЗ, стимуляторы' },
  ] },
  { id: 'kitchen', name: 'Кухня', icon: '🍳', desc: 'Еда, напитки и самогон на продажу.', levels: [
    { money: 4000, items: [{ id: 'b_gas', n: 1 }, { id: 'b_matches', n: 2 }], effect: 'Простая еда' },
    { money: 25000, items: [{ id: 'b_pipe', n: 2 }, { id: 'b_bolts', n: 3 }, { id: 'b_copper', n: 1 }], plv: 4, effect: 'Самогон, сухпайки' },
  ] },
  { id: 'water', name: 'Фильтр воды', icon: '🚰', desc: 'Сам производит чистую воду.', levels: [
    { money: 12000, items: [{ id: 'b_water_filter', n: 1 }, { id: 'b_pipe', n: 2 }], effect: '1 бутылка воды / 8 мин (до 4)' },
    { money: 40000, items: [{ id: 'b_water_filter', n: 2 }, { id: 'b_motor', n: 1 }], req: { generator: 1 }, effect: '1 бутылка воды / 4 мин (до 6)' },
  ] },
  { id: 'garden', name: 'Теплица', icon: '🌱', desc: 'Выращивает еду и травы.', levels: [
    { money: 8000, items: [{ id: 'b_seeds', n: 2 }, { id: 'b_fertilizer', n: 1 }], effect: 'Яблоко / 10 мин (до 4)' },
    { money: 30000, items: [{ id: 'b_seeds', n: 3 }, { id: 'b_bulb', n: 4 }], req: { generator: 1 }, effect: 'Ещё и лечебные травы / 10 мин' },
  ] },
];
export const stationById = (id: string) => STATIONS.find(s => s.id === id)!;
export const STASH_ROWS = [14, 22, 32, 44];

export interface Recipe { id: string; station: string; lvl: number; in: { id: string; n: number }[]; out: { id: string; n: number }; time: number }
const R = (station: string, lvl: number, out: [string, number], ins: [string, number][], time: number): Recipe =>
  ({ id: `${station}_${out[0]}`, station, lvl, out: { id: out[0], n: out[1] }, in: ins.map(([id, n]) => ({ id, n })), time });

export const RECIPES: Recipe[] = [
  R('workbench', 1, ['ammo_9_fmj', 30], [['b_casings', 1], ['b_gunpowder', 1], ['b_lead', 1]], 60),
  R('workbench', 1, ['ammo_12_buck', 12], [['b_casings', 1], ['b_gunpowder', 1], ['b_lead', 1]], 60),
  R('workbench', 1, ['thr_pipe', 1], [['b_pipe', 1], ['b_gunpowder', 1], ['b_tape', 1]], 90),
  R('workbench', 1, ['bat_nails', 1], [['b_planks', 1], ['b_nails', 1]], 45),
  R('workbench', 1, ['rig_belt', 1], [['b_cloth', 2], ['b_rope', 1]], 60),
  R('workbench', 1, ['thr_molotov', 1], [['b_vodka', 1], ['b_cloth', 1]], 30),
  R('workbench', 1, ['thr_firecracker', 2], [['b_gunpowder', 1], ['b_magazine', 1]], 30),
  R('workbench', 2, ['ammo_556_fmj', 30], [['b_casings', 2], ['b_gunpowder', 1], ['b_lead', 1]], 120),
  R('workbench', 2, ['ammo_762_fmj', 30], [['b_casings', 2], ['b_gunpowder', 1], ['b_lead', 1]], 120),
  R('workbench', 2, ['ammo_45_fmj', 30], [['b_casings', 1], ['b_gunpowder', 1], ['b_lead', 1]], 90),
  R('workbench', 2, ['ammo_9_ap', 30], [['ammo_9_fmj', 30], ['b_scrap', 1], ['b_gunpowder', 1]], 120),
  R('workbench', 2, ['thr_frag', 1], [['b_gunpowder', 2], ['b_scrap', 1], ['b_springs', 1]], 150),
  R('workbench', 2, ['armor_tires', 1], [['b_scrap', 2], ['b_rope', 2], ['b_ducttape', 1]], 120),
  R('workbench', 2, ['bp_tourist', 1], [['b_cloth', 3], ['b_rope', 2], ['bp_school', 1]], 180),
  R('workbench', 3, ['ammo_556_ap', 30], [['ammo_556_fmj', 30], ['b_scrap', 2], ['b_gunpowder', 1]], 240),
  R('workbench', 3, ['ammo_762_ap', 30], [['ammo_762_fmj', 30], ['b_scrap', 2], ['b_gunpowder', 1]], 240),
  R('workbench', 3, ['ammo_308_fmj', 20], [['b_casings', 2], ['b_gunpowder', 2], ['b_lead', 2]], 200),
  R('workbench', 3, ['bp_army', 1], [['b_cloth', 4], ['b_leather', 2], ['b_ducttape', 2]], 300),
  R('workbench', 3, ['secure_box', 1], [['secure_pouch', 1], ['b_scrap', 4], ['b_magnet', 2], ['b_leather', 3]], 600),
  R('workbench', 3, ['secure_case', 1], [['secure_box', 1], ['v_goldbar', 1], ['b_motor', 1], ['b_chip', 2]], 900),
  R('medbay', 1, ['med_bandage', 2], [['b_cloth', 1], ['b_gauze', 1]], 40),
  R('medbay', 1, ['med_splint', 1], [['b_planks', 1], ['b_tape', 1]], 40),
  R('medbay', 1, ['med_iodine', 2], [['b_alcohol', 1]], 40),
  R('medbay', 1, ['med_car', 1], [['med_bandage', 2], ['med_iodine', 1], ['b_gloves', 1]], 90),
  R('medbay', 2, ['med_ifak', 1], [['med_car', 1], ['med_tourniquet', 1], ['b_saline', 1]], 150),
  R('medbay', 2, ['med_painkill', 1], [['b_herbs', 2], ['b_chem', 1]], 90),
  R('medbay', 2, ['med_antibio', 1], [['b_chem', 2], ['b_syringe', 1]], 150),
  R('medbay', 2, ['med_tourniquet', 1], [['b_rope', 1], ['b_cloth', 1]], 60),
  R('medbay', 3, ['stim_rush', 1], [['b_chem', 2], ['b_syringe', 1], ['drink_energy', 2]], 300),
  R('medbay', 3, ['stim_regen', 1], [['b_chem', 2], ['b_saline', 2], ['med_antibio', 1]], 300),
  R('medbay', 3, ['med_army', 1], [['med_ifak', 2], ['b_saline', 2], ['b_syringe', 2]], 300),
  R('kitchen', 1, ['food_rusk', 2], [['b_flour', 1]], 40),
  R('kitchen', 1, ['food_stew', 1], [['b_grain', 1], ['b_salt', 1]], 60),
  R('kitchen', 1, ['drink_energy', 1], [['drink_coffee', 1], ['b_sugar', 1]], 45),
  R('kitchen', 2, ['b_moonshine', 1], [['b_sugar', 2], ['b_grain', 1]], 240),
  R('kitchen', 2, ['food_mre', 1], [['food_stew', 1], ['food_crackers', 1], ['drink_water', 1]], 120),
  R('kitchen', 2, ['v_cognac', 1], [['b_moonshine', 2], ['b_herbs', 1], ['b_sugar', 1]], 600),
];

export const xpForLevel = (lv: number) => Math.round(500 * Math.pow(lv, 1.45));
export const MAX_LEVEL = 30;
