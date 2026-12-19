// Builds optimized game models from the CC0 Quaternius packs (downloaded from poly.pizza).
// Usage: node scripts/build-assets.mjs <dir with pack folders>
// Output: public/models/chars/*.glb (skinned characters) and public/models/props.glb (all static models merged,
// every model is a top-level node named by its id).
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, resample, textureCompress, meshopt, mergeDocuments, unpartition, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node scripts/build-assets.mjs <src dir>'); process.exit(1); }
const OUT = 'public/models';
mkdirSync(join(OUT, 'chars'), { recursive: true });

const PA = 'Post-Apocolypse-Pack', TOON = 'Toon-Shooter-Game-Kit', NAT = 'Stylized-Nature-MegaKit', HOUSE = 'Ultimate-House-Interior-Pack',
  FURN = 'Furniture-Pack', SURV = 'Survival-Pack', CARS = 'Cars-Bundle', GUNS = 'Ultimate-Guns-Pack';

// id -> source file
const CHARS = {
  matt: `${PA}/Characters_Matt`, shaun: `${PA}/Characters_Shaun`, lis: `${PA}/Lis`, sam: `${PA}/Characters_Sam`,
  bandit: `${TOON}/Character_Enemy`, soldier: `${TOON}/Character_Soldier`, hazmat: `${TOON}/Character_Hazmat`,
  zombie: `${PA}/Zombie`, brute: `${PA}/Big_arm`, crawler: `${PA}/Zombie_half`,
};
const KEEP_ANIMS = new Set(['Idle', 'Idle_Gun', 'Idle_Shoot', 'Idle_Attack', 'Walk', 'Walk_Gun', 'Walk_Shoot', 'Run', 'Run_Gun', 'Run_Shoot', 'Run_Arms', 'Run_Attack',
  'Death', 'HitReact', 'Punch', 'Slash', 'Stab', 'Crawl', 'Wave', 'Yes']);

const PROPS = {
  // nature
  pine: `${NAT}/Pine`, tree: `${NAT}/Tree`, deadtree: `${NAT}/Dead_Tree`, twisted: `${NAT}/Twisted_Tree`, bush: `${NAT}/Bush`, bushf: `${NAT}/Bush_with_Flowers`,
  grass: `${NAT}/Grass`, grassw: `${NAT}/Grass_Wispy`, tallgrass: `${NAT}/Tall_Grass`, fern: `${NAT}/Fern`, rock: `${NAT}/Rock_Medium`, pebble: `${NAT}/Pebble_Round`,
  flowers: `${NAT}/Flower_Group`, mushroom: `${NAT}/Mushroom`, plant: `${NAT}/Plant_Big`, clover: `${NAT}/Clover`,
  // street / industrial
  crate: `${TOON}/Crate`, dumpster: `${TOON}/Dumpster`, trashopen: `${TOON}/Trash_Container_Open`, brokencar: `${TOON}/Broken_Car`, barrel_x: `${TOON}/Exploding_Barrel`,
  barrier: `${TOON}/Barrier_Large`, barrier1: `${TOON}/Barrier_Single`, barriertrash: `${TOON}/Barrier_Trash`, boxes: `${TOON}/Cardboard_Boxes`, papers: `${TOON}/Debris_Papers`, debris: `${TOON}/Debris_Pile`,
  fence: `${TOON}/Fence`, fencelong: `${TOON}/Fence_Long`, metalfence: `${TOON}/Metal_Fence`, pallet: `${TOON}/Pallet`, palletb: `${TOON}/Pallet_Broken`, pipes: `${TOON}/Pipes`,
  sandbag: `${TOON}/Sack_Trench`, sandbag_s: `${TOON}/Sack_Trench_Small`, shipcont: `${TOON}/Shipping_Container`, streetlight: `${TOON}/Street_Light`, tires: `${TOON}/Tires`,
  cone: `${TOON}/Traffic_Cone`, watertank: `${TOON}/Water_Tank`, planks: `${TOON}/Wood_Planks`, contsmall: `${TOON}/Container_Small`, health: `${TOON}/Health`, key: `${TOON}/Key`,
  grenade: `${TOON}/Grenade`, firegrenade: `${TOON}/Fire_Grenade`, gascan: `${TOON}/Gas_Can`, sign: `${TOON}/Sign`, tank: `${TOON}/Tank`, gastank: `${TOON}/Gas_Tank`, brickwall: `${TOON}/Brick_Wall`,
  pa_barrel: `${PA}/Barrel`, chest: `${PA}/Chest`, cinder: `${PA}/Cinder_Block`, cont_green: `${PA}/Container_Green`, cont_red: `${PA}/Container_Red`, couch_d: `${PA}/Damaged_Couch`,
  hydrant: `${PA}/Fire_Hydrant`, plasticbar: `${PA}/Plastic_Barrier`, lamp_pa: `${PA}/Street_Light`, townsign: `${PA}/Town_Sign`, trafficbar: `${PA}/Traffic_Barrier`, trafficlight: `${PA}/Traffic_Light`,
  trashbag: `${PA}/Trash_Bag`, trashbags: `${PA}/Trash_Bags`, watertower: `${PA}/Water_Tower`, wheel: `${PA}/Wheel`, wheels: `${PA}/Wheels_Stack`, blood: `${PA}/Blood`, bloodsplat: `${PA}/Blood_Splat`,
  axe: `${PA}/Axe`, bat: `${PA}/Wooden_Bat_Barbed`, batsaw: `${PA}/Wooden_Bat_Saw`, spear: `${PA}/Spear`, guitar: `${PA}/Guitar`, knife: `${PA}/Knife`,
  // vehicles
  car: `${CARS}/Car`, policecar: `${CARS}/Police_Car`, suv: `${CARS}/SUV`, sportscar: `${CARS}/Sports_Car`, taxi: `${CARS}/Taxi`,
  // furniture
  bed: `${HOUSE}/Bed_Single`, bed2: `${FURN}/Bed_Double`, bunk: `${HOUSE}/Bunk_Bed`, table: `${FURN}/Table`, desk: `${FURN}/Desk`, chair: `${FURN}/Chair`, officechair: `${FURN}/Office_Chair`,
  closet: `${FURN}/Closet`, closet_s: `${FURN}/Short_Closet`, drawer: `${HOUSE}/Drawer`, bookcase: `${FURN}/Bookcase_with_Books`, couch: `${HOUSE}/Couch_Medium`, lcouch: `${HOUSE}/L_Couch`,
  fridge: `${HOUSE}/Kitchen_Fridge`, sink: `${HOUSE}/Kitchen_Sink`, oven: `${HOUSE}/Oven`, shelf: `${HOUSE}/Shelf_Large`, shelf_s: `${HOUSE}/Shelf_Small`, washer: `${HOUSE}/Washing_Machine`,
  toilet: `${HOUSE}/Toilet`, bathtub: `${HOUSE}/Bathtub`, nightstand: `${HOUSE}/Night_Stand`, door: `${HOUSE}/Door`, trashcan: `${HOUSE}/Trashcan_Large`, houseplant: `${HOUSE}/Houseplant`,
  deadplant: `${HOUSE}/Dead_Houseplant`, floorlamp: `${HOUSE}/Light_Floor`, rug: `${HOUSE}/Rug`, rugr: `${HOUSE}/Round_Rug`, fireplace: `${HOUSE}/Fireplace`, stool: `${HOUSE}/Stool`,
  rtable: `${HOUSE}/Table_Round_Small`, ceilinglight: `${HOUSE}/Light_Ceiling_Single`, desklamp: `${HOUSE}/Light_Desk`,
  // survival items (world loot + icons + hideout)
  backpack: `${SURV}/Backpack`, battery: `${SURV}/Battery`, can: `${SURV}/Can`, canred: `${SURV}/Can_Red`, compass: `${SURV}/Compass`, firstaid: `${SURV}/First_Aid_Kit`,
  flaregun: `${SURV}/Flare_Gun`, gascan2: `${SURV}/Gas_Can`, matchbox: `${SURV}/Matchbox`, pan: `${SURV}/Pan`, pot: `${SURV}/Pot`, propane: `${SURV}/Propane_Tank`, radio: `${SURV}/Radio`,
  phone: `${SURV}/Phone`, shovel: `${SURV}/Shovel`, bottle: `${SURV}/Water_Bottle`, log: `${SURV}/Wood_Log`, bonfire: `${SURV}/Bonfire`, tent: `${SURV}/Tent`, torch: `${SURV}/Torch`,
  beartrap: `${SURV}/Bear_Trap`, s_axe: `${SURV}/Axe`, s_knife: `${SURV}/Knife`,
  // guns (icons)
  g_ar: `${GUNS}/Assault_Rifle`, g_bullpup: `${GUNS}/Bullpup`, g_pistol: `${GUNS}/Pistol`, g_revolver: `${GUNS}/Revolver`, g_shotgun: `${GUNS}/Shotgun`, g_sawn: `${GUNS}/Shotgun_Sawed_Off`,
  g_shotshort: `${GUNS}/Shotgun_Short_Stock`, g_sniper: `${GUNS}/Sniper_Rifle`, g_smg: `${GUNS}/Submachine_Gun`, g_scope: `${GUNS}/Scope`, g_ak: `${TOON}/Ak47`, g_sniper2: `${TOON}/Sniper`,
  g_rpg: `${TOON}/Rocket_Launcher`, g_gl: `${TOON}/Grenade_Launcher`, g_pa_rifle: `${PA}/Rifle`, g_pa_smg: `${PA}/Smg`,
};

// heavy models get decimated (ratio of triangles kept)
const SIMPLIFY = { pine: 0.3, tree: 0.25, deadtree: 0.2, twisted: 0.3, bush: 0.4, bushf: 0.35, flowers: 0.2, fern: 0.4, rock: 0.5, plant: 0.3, clover: 0.3, mushroom: 0.5,
  car: 0.6, policecar: 0.6, suv: 0.6, sportscar: 0.6, taxi: 0.6, brokencar: 0.5, tank: 0.5, watertower: 0.6 };

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const optimize = async (doc, texSize) => {
  await doc.transform(
    dedup(), prune(), weld(), resample(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 82 }),
    unpartition(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
};

let total = 0;
for (const [id, src] of Object.entries(CHARS)) {
  const doc = await io.read(join(SRC, src + '.glb'));
  const root = doc.getRoot();
  // drop duplicated / unused animations ("CharacterArmature|Idle" and "Idle" are the same clip)
  const seen = new Set();
  for (const a of root.listAnimations()) {
    const n = a.getName().split('|').pop();
    if (!KEEP_ANIMS.has(n) || seen.has(n)) { a.dispose(); continue; }
    seen.add(n); a.setName(n);
  }
  await optimize(doc, 512);
  const out = join(OUT, 'chars', id + '.glb');
  await io.write(out, doc);
  total += statSync(out).size;
  console.log('char', id, (statSync(out).size / 1024).toFixed(0) + 'KB', [...seen].join(','));
}

const props = new Document();
props.createBuffer();
const scene = props.createScene('props');
for (const [id, src] of Object.entries(PROPS)) {
  let doc;
  try { doc = await io.read(join(SRC, src + '.glb')); } catch (e) { console.warn('skip', id, e.message); continue; }
  for (const a of doc.getRoot().listAnimations()) a.dispose();
  if (SIMPLIFY[id]) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: SIMPLIFY[id], error: 0.02, lockBorder: false }));
  const before = new Set(props.getRoot().listScenes());
  mergeDocuments(props, doc);
  const added = props.getRoot().listScenes().filter(s => !before.has(s));
  const holder = props.createNode(id);
  for (const s of added) { for (const n of s.listChildren()) holder.addChild(n); s.dispose(); }
  scene.addChild(holder);
}
props.getRoot().setDefaultScene(scene);
await optimize(props, 256);
const pout = join(OUT, 'props.glb');
await io.write(pout, props);
total += statSync(pout).size;
console.log('props', (statSync(pout).size / 1024).toFixed(0) + 'KB', Object.keys(PROPS).length, 'models');
console.log('total', (total / 1024 / 1024).toFixed(2) + 'MB');
writeFileSync(join(OUT, 'LICENSE.txt'), 'Models: Quaternius (quaternius.com), CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/\n');
