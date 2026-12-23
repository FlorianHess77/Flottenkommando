/**
 * ZENTRALE SCHIFFSKONFIGURATION
 * =============================
 * Alle Werte der Schiffsklassen stehen hier und können frei angepasst werden.
 * Einheiten: Längen in Metern, Geschwindigkeit in Knoten, Panzerung in Millimetern,
 * Kaliber in Millimetern, Nachladezeit in Sekunden (1 Runde = 60 s).
 *
 * Reichweiten und Geschwindigkeiten sind gegenüber der Realität skaliert,
 * damit auf der 12 × 12 km großen Karte spannende Gefechte entstehen.
 */

export type ShipClassId = 'destroyer' | 'lightCruiser' | 'heavyCruiser' | 'battleship' | 'submarine' | 'carrier';

/** Trefferzonen des Schadensmodells. */
export type HitZone = 'bow' | 'midship' | 'stern' | 'turret' | 'bridge' | 'engine' | 'rudder' | 'magazine';

export type WeaponGroupId = 'main' | 'secondary' | 'torpedo' | 'depthCharge';

export interface GunSpec {
  kind: 'gun';
  /** Kaliber in mm. */
  caliber: number;
  /** Mündungsgeschwindigkeit in m/s (skaliert). */
  muzzleVelocity: number;
  /** Granatenmasse in kg. */
  shellMass: number;
  /** Maximale Rohrerhöhung in Grad. */
  maxElevation: number;
  /** Minimale Rohrerhöhung in Grad. */
  minElevation: number;
  /** Grundstreuung als Winkel in Milliradiant (1 mrad ≈ 1 m auf 1 km). */
  dispersion: number;
  /** Salven pro Runde. */
  salvosPerRound: number;
  /** Mitgeführte Munition pro Rohr. */
  ammoPerBarrel: number;
  /** Panzerdurchschlag in mm bei 1 km Entfernung und senkrechtem Auftreffen (AP). */
  penetrationAt1km: number;
  /** Grundschaden eines Treffers (AP). HE verursacht weniger direkten Schaden, aber Brände. */
  damage: number;
}

export interface TorpedoSpec {
  kind: 'torpedo';
  /** Laufgeschwindigkeit in Knoten (skaliert). */
  speedKn: number;
  /** Maximale Laufstrecke in Metern. */
  range: number;
  damage: number;
  /** Torpedos pro Schiff insgesamt (Nachladungen inklusive). */
  ammo: number;
  /** Max. Fächerwinkel zwischen äußeren Torpedos in Grad. */
  maxSpread: number;
}

export interface DepthChargeSpec {
  kind: 'depthCharge';
  /** Wurfweite nach achtern in m. */
  throwRange: number;
  /** Wirkradius der Detonation in m. */
  lethalRadius: number;
  damage: number;
  ammo: number;
  /** Sinkgeschwindigkeit in m/s. */
  sinkRate: number;
}

export type WeaponSpec = GunSpec | TorpedoSpec | DepthChargeSpec;

/** Eine Lafette (Turm, Torpedorohrsatz, Wasserbombenwerfer) auf dem Schiff. */
export interface MountSpec {
  group: WeaponGroupId;
  /** Längsposition relativ zur Schiffsmitte als Anteil der Schiffslänge (+0.5 = Bug, -0.5 = Heck). */
  x: number;
  /** Querposition als Anteil der Breite (+0.5 = Steuerbord, -0.5 = Backbord). */
  y: number;
  /** Höhe über der Wasserlinie in m (für Darstellung und Mündungshöhe). */
  z: number;
  /** Grundausrichtung in Grad relativ zum Bug (0 = voraus, 180 = achteraus, 90 = Steuerbord). */
  facing: number;
  /** Seitenrichtbereich in Grad zu jeder Seite der Grundausrichtung. */
  arc: number;
  barrels: number;
  /** Überhöhter Turm (nur für die Darstellung). */
  superfiring?: boolean;
}

export interface ArmorSpec {
  /** Gürtelpanzer Mitte */
  belt: number;
  /** Bug und Heck */
  ends: number;
  deck: number;
  turret: number;
  /** Lafetten der Mittelartillerie (nur Splitterschutz) */
  secondary: number;
  bridge: number;
}

export interface SquadronSpec {
  type: 'torpedoBomber' | 'diveBomber' | 'fighter';
  count: number;
}

export interface ShipClassSpec {
  id: ShipClassId;
  name: string;
  /** Kosten im Flottenbau. */
  points: number;
  maxSpeedKn: number;
  /** Höchstfahrt rückwärts in Knoten. */
  reverseSpeedKn: number;
  /** Beschleunigung in m/s². */
  acceleration: number;
  /** Wendekreisradius bei voller Ruderlage in m. */
  turnRadius: number;
  /** Zeit, um das Ruder von mittschiffs auf hart zu legen, in s. */
  rudderTime: number;
  length: number;
  beam: number;
  draft: number;
  /** Freibord (Deckhöhe über Wasser) in m. */
  freeboard: number;
  /** Höhe der Aufbauten über dem Deck in m (Zielfläche für Granaten). */
  superstructureHeight: number;
  /** Wasserverdrängung in Tonnen (zählt für die Punktewertung). */
  displacement: number;
  armor: ArmorSpec;
  /** Strukturpunkte: fällt dieser Wert auf 0, sinkt das Schiff. */
  structure: number;
  /** Auftriebsreserve: Wassereinbruch zehrt sie auf. */
  buoyancy: number;
  /** Stärke der Schadenskontrolle (0 … 1): Brandbekämpfung, Lecksicherung, Reparaturen. */
  damageControl: number;
  /** Sichtweite in m bei klarem Wetter. */
  sightRange: number;
  /** Flakstärke (Abschusschance-Faktor gegen Flugzeuge pro Runde in Reichweite). */
  aa: number;
  /** Sonarreichweite in m (0 = kein Sonar). */
  sonarRange: number;
  /** Kann einen Rauchschirm legen. */
  smoke: boolean;
  /** U-Boot: maximale Tauchtiefe in m und Unterwasserfahrt. */
  submarine?: { maxDepth: number; submergedSpeedKn: number };
  squadrons?: SquadronSpec[];
  weapons: Partial<Record<WeaponGroupId, WeaponSpec>>;
  mounts: MountSpec[];
}

const destroyer: ShipClassSpec = {
  id: 'destroyer',
  name: 'Zerstörer',
  points: 100,
  maxSpeedKn: 36,
  reverseSpeedKn: 10,
  acceleration: 0.35,
  turnRadius: 380,
  rudderTime: 8,
  length: 112,
  beam: 11,
  draft: 3.8,
  freeboard: 5.5,
  superstructureHeight: 7,
  displacement: 2100,
  armor: { belt: 12, ends: 8, deck: 10, turret: 12, secondary: 10, bridge: 8 },
  structure: 100,
  buoyancy: 100,
  damageControl: 0.5,
  sightRange: 4500,
  aa: 0.6,
  sonarRange: 1500,
  smoke: true,
  weapons: {
    main: {
      kind: 'gun', caliber: 127, muzzleVelocity: 300, shellMass: 25, maxElevation: 40, minElevation: -5,
      dispersion: 6, salvosPerRound: 2, ammoPerBarrel: 40, penetrationAt1km: 90, damage: 9,
    },
    torpedo: { kind: 'torpedo', speedKn: 45, range: 6000, damage: 60, ammo: 8, maxSpread: 20 },
    depthCharge: { kind: 'depthCharge', throwRange: 80, lethalRadius: 25, damage: 45, ammo: 12, sinkRate: 3 },
  },
  mounts: [
    { group: 'main', x: 0.36, y: 0, z: 6.5, facing: 0, arc: 145, barrels: 2 },
    { group: 'main', x: 0.26, y: 0, z: 8.5, facing: 0, arc: 135, barrels: 1, superfiring: true },
    { group: 'main', x: -0.38, y: 0, z: 6, facing: 180, arc: 145, barrels: 2 },
    { group: 'torpedo', x: -0.06, y: 0, z: 6, facing: 90, arc: 70, barrels: 4 },
    { group: 'torpedo', x: -0.18, y: 0, z: 6, facing: -90, arc: 70, barrels: 4 },
    { group: 'depthCharge', x: -0.49, y: 0, z: 4, facing: 180, arc: 0, barrels: 1 },
  ],
};

const lightCruiser: ShipClassSpec = {
  id: 'lightCruiser',
  name: 'Leichter Kreuzer',
  points: 180,
  maxSpeedKn: 33,
  reverseSpeedKn: 9,
  acceleration: 0.25,
  turnRadius: 560,
  rudderTime: 10,
  length: 180,
  beam: 18,
  draft: 6,
  freeboard: 7.5,
  superstructureHeight: 10,
  displacement: 9500,
  armor: { belt: 90, ends: 25, deck: 50, turret: 75, secondary: 15, bridge: 40 },
  structure: 220,
  buoyancy: 220,
  damageControl: 0.55,
  sightRange: 5500,
  aa: 1.2,
  sonarRange: 0,
  smoke: false,
  weapons: {
    main: {
      kind: 'gun', caliber: 152, muzzleVelocity: 335, shellMass: 50, maxElevation: 45, minElevation: -5,
      dispersion: 5.5, salvosPerRound: 2, ammoPerBarrel: 30, penetrationAt1km: 150, damage: 14,
    },
    secondary: {
      kind: 'gun', caliber: 102, muzzleVelocity: 280, shellMass: 15, maxElevation: 60, minElevation: -5,
      dispersion: 7, salvosPerRound: 2, ammoPerBarrel: 40, penetrationAt1km: 55, damage: 6,
    },
    torpedo: { kind: 'torpedo', speedKn: 45, range: 6000, damage: 60, ammo: 6, maxSpread: 20 },
  },
  mounts: [
    { group: 'main', x: 0.32, y: 0, z: 9, facing: 0, arc: 145, barrels: 3 },
    { group: 'main', x: 0.23, y: 0, z: 12, facing: 0, arc: 135, barrels: 3, superfiring: true },
    { group: 'main', x: -0.25, y: 0, z: 12, facing: 180, arc: 135, barrels: 3, superfiring: true },
    { group: 'main', x: -0.34, y: 0, z: 9, facing: 180, arc: 145, barrels: 3 },
    { group: 'secondary', x: 0.02, y: 0.4, z: 11, facing: 90, arc: 80, barrels: 2 },
    { group: 'secondary', x: 0.02, y: -0.4, z: 11, facing: -90, arc: 80, barrels: 2 },
    { group: 'torpedo', x: -0.12, y: 0.42, z: 8, facing: 90, arc: 60, barrels: 3 },
    { group: 'torpedo', x: -0.12, y: -0.42, z: 8, facing: -90, arc: 60, barrels: 3 },
  ],
};

const heavyCruiser: ShipClassSpec = {
  id: 'heavyCruiser',
  name: 'Schwerer Kreuzer',
  points: 240,
  maxSpeedKn: 32,
  reverseSpeedKn: 8,
  acceleration: 0.22,
  turnRadius: 650,
  rudderTime: 11,
  length: 200,
  beam: 21,
  draft: 6.5,
  freeboard: 8,
  superstructureHeight: 12,
  displacement: 14000,
  armor: { belt: 125, ends: 30, deck: 60, turret: 120, secondary: 25, bridge: 60 },
  structure: 300,
  buoyancy: 300,
  damageControl: 0.6,
  sightRange: 6000,
  aa: 1.4,
  sonarRange: 0,
  smoke: false,
  weapons: {
    main: {
      kind: 'gun', caliber: 203, muzzleVelocity: 365, shellMass: 120, maxElevation: 45, minElevation: -5,
      dispersion: 5, salvosPerRound: 1, ammoPerBarrel: 30, penetrationAt1km: 230, damage: 24,
    },
    secondary: {
      kind: 'gun', caliber: 127, muzzleVelocity: 290, shellMass: 25, maxElevation: 60, minElevation: -5,
      dispersion: 6.5, salvosPerRound: 2, ammoPerBarrel: 40, penetrationAt1km: 85, damage: 8,
    },
    torpedo: { kind: 'torpedo', speedKn: 45, range: 6000, damage: 60, ammo: 6, maxSpread: 20 },
  },
  mounts: [
    { group: 'main', x: 0.3, y: 0, z: 9.5, facing: 0, arc: 145, barrels: 3 },
    { group: 'main', x: 0.21, y: 0, z: 13, facing: 0, arc: 135, barrels: 3, superfiring: true },
    { group: 'main', x: -0.3, y: 0, z: 9.5, facing: 180, arc: 145, barrels: 3 },
    { group: 'secondary', x: 0.04, y: 0.4, z: 12, facing: 90, arc: 80, barrels: 2 },
    { group: 'secondary', x: 0.04, y: -0.4, z: 12, facing: -90, arc: 80, barrels: 2 },
    { group: 'secondary', x: -0.1, y: 0.4, z: 12, facing: 90, arc: 80, barrels: 2 },
    { group: 'secondary', x: -0.1, y: -0.4, z: 12, facing: -90, arc: 80, barrels: 2 },
    { group: 'torpedo', x: -0.16, y: 0.42, z: 8.5, facing: 90, arc: 60, barrels: 3 },
    { group: 'torpedo', x: -0.16, y: -0.42, z: 8.5, facing: -90, arc: 60, barrels: 3 },
  ],
};

const battleship: ShipClassSpec = {
  id: 'battleship',
  name: 'Schlachtschiff',
  points: 400,
  maxSpeedKn: 28,
  reverseSpeedKn: 7,
  acceleration: 0.15,
  turnRadius: 900,
  rudderTime: 14,
  length: 250,
  beam: 33,
  draft: 9.5,
  freeboard: 9,
  superstructureHeight: 18,
  displacement: 45000,
  armor: { belt: 330, ends: 60, deck: 150, turret: 400, secondary: 40, bridge: 250 },
  structure: 600,
  buoyancy: 600,
  damageControl: 0.7,
  sightRange: 7000,
  aa: 2,
  sonarRange: 0,
  smoke: false,
  weapons: {
    main: {
      kind: 'gun', caliber: 381, muzzleVelocity: 375, shellMass: 800, maxElevation: 40, minElevation: -3,
      dispersion: 4.5, salvosPerRound: 1, ammoPerBarrel: 25, penetrationAt1km: 520, damage: 60,
    },
    secondary: {
      kind: 'gun', caliber: 152, muzzleVelocity: 305, shellMass: 45, maxElevation: 45, minElevation: -5,
      dispersion: 6, salvosPerRound: 2, ammoPerBarrel: 30, penetrationAt1km: 140, damage: 13,
    },
  },
  mounts: [
    { group: 'main', x: 0.3, y: 0, z: 10.5, facing: 0, arc: 145, barrels: 3 },
    { group: 'main', x: 0.2, y: 0, z: 14.5, facing: 0, arc: 135, barrels: 3, superfiring: true },
    { group: 'main', x: -0.3, y: 0, z: 10.5, facing: 180, arc: 145, barrels: 3 },
    { group: 'secondary', x: 0.07, y: 0.42, z: 12.5, facing: 90, arc: 75, barrels: 2 },
    { group: 'secondary', x: 0.07, y: -0.42, z: 12.5, facing: -90, arc: 75, barrels: 2 },
    { group: 'secondary', x: -0.12, y: 0.42, z: 12.5, facing: 90, arc: 75, barrels: 2 },
    { group: 'secondary', x: -0.12, y: -0.42, z: 12.5, facing: -90, arc: 75, barrels: 2 },
  ],
};

const submarine: ShipClassSpec = {
  id: 'submarine',
  name: 'U-Boot',
  points: 120,
  maxSpeedKn: 17,
  reverseSpeedKn: 6,
  acceleration: 0.2,
  turnRadius: 320,
  rudderTime: 6,
  length: 70,
  beam: 6.5,
  draft: 4.8,
  freeboard: 2.2,
  superstructureHeight: 3.4,
  displacement: 870,
  armor: { belt: 0, ends: 0, deck: 0, turret: 0, secondary: 0, bridge: 10 },
  structure: 60,
  buoyancy: 50,
  damageControl: 0.45,
  sightRange: 3500,
  aa: 0.2,
  sonarRange: 0,
  smoke: false,
  submarine: { maxDepth: 120, submergedSpeedKn: 7.5 },
  weapons: {
    main: {
      kind: 'gun', caliber: 88, muzzleVelocity: 268, shellMass: 9, maxElevation: 30, minElevation: -5,
      dispersion: 8, salvosPerRound: 2, ammoPerBarrel: 40, penetrationAt1km: 45, damage: 5,
    },
    torpedo: { kind: 'torpedo', speedKn: 40, range: 6500, damage: 70, ammo: 14, maxSpread: 15 },
  },
  mounts: [
    { group: 'main', x: 0.18, y: 0, z: 3, facing: 0, arc: 150, barrels: 1 },
    { group: 'torpedo', x: 0.5, y: 0, z: -1.5, facing: 0, arc: 30, barrels: 4 },
    { group: 'torpedo', x: -0.5, y: 0, z: -1.5, facing: 180, arc: 30, barrels: 1 },
  ],
};

const carrier: ShipClassSpec = {
  id: 'carrier',
  name: 'Flugzeugträger',
  points: 380,
  maxSpeedKn: 32,
  reverseSpeedKn: 8,
  acceleration: 0.16,
  turnRadius: 900,
  rudderTime: 13,
  length: 250,
  beam: 30,
  draft: 8,
  freeboard: 16,
  superstructureHeight: 9,
  displacement: 27000,
  armor: { belt: 100, ends: 30, deck: 60, turret: 30, secondary: 25, bridge: 30 },
  structure: 420,
  buoyancy: 420,
  damageControl: 0.6,
  sightRange: 6000,
  aa: 2.5,
  sonarRange: 0,
  smoke: false,
  squadrons: [
    { type: 'torpedoBomber', count: 6 },
    { type: 'torpedoBomber', count: 6 },
    { type: 'diveBomber', count: 6 },
    { type: 'diveBomber', count: 6 },
    { type: 'fighter', count: 6 },
  ],
  weapons: {
    secondary: {
      kind: 'gun', caliber: 127, muzzleVelocity: 290, shellMass: 25, maxElevation: 60, minElevation: -5,
      dispersion: 6.5, salvosPerRound: 2, ammoPerBarrel: 40, penetrationAt1km: 85, damage: 8,
    },
  },
  mounts: [
    { group: 'secondary', x: 0.3, y: 0.45, z: 15, facing: 60, arc: 80, barrels: 2 },
    { group: 'secondary', x: 0.3, y: -0.45, z: 15, facing: -60, arc: 80, barrels: 2 },
    { group: 'secondary', x: -0.3, y: 0.45, z: 15, facing: 120, arc: 80, barrels: 2 },
    { group: 'secondary', x: -0.3, y: -0.45, z: 15, facing: -120, arc: 80, barrels: 2 },
  ],
};

export const SHIP_CLASSES: Readonly<Record<ShipClassId, ShipClassSpec>> = {
  destroyer,
  lightCruiser,
  heavyCruiser,
  battleship,
  submarine,
  carrier,
};

export const SHIP_CLASS_ORDER: readonly ShipClassId[] = [
  'destroyer', 'lightCruiser', 'heavyCruiser', 'battleship', 'submarine', 'carrier',
];

export function getShipClass(id: ShipClassId): ShipClassSpec {
  return SHIP_CLASSES[id];
}
