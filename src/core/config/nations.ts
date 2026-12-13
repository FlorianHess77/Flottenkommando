/**
 * Nationen. Für die Spielbalance haben alle Nationen identische Schiffswerte;
 * sie unterscheiden sich in Anstrich, Flagge und Schiffsnamen.
 */
import type { ShipClassId } from './ships';

export type NationId = 'rn' | 'usn' | 'km' | 'ijn';

export interface NationSpec {
  id: NationId;
  name: string;
  short: string;
  /** Rumpffarbe (hex) */
  hull: number;
  /** Aufbautenfarbe */
  superstructure: number;
  /** Decksfarbe */
  deck: number;
  shipNames: Readonly<Record<ShipClassId, readonly string[]>>;
}

export const NATIONS: Readonly<Record<NationId, NationSpec>> = {
  rn: {
    id: 'rn',
    name: 'Royal Navy',
    short: 'RN',
    hull: 0x8a9299,
    superstructure: 0x9aa3aa,
    deck: 0x9b8a6e,
    shipNames: {
      destroyer: ['HMS Javelin', 'HMS Kelly', 'HMS Cossack', 'HMS Onslow', 'HMS Jervis', 'HMS Tartar'],
      lightCruiser: ['HMS Belfast', 'HMS Ajax', 'HMS Sheffield', 'HMS Edinburgh'],
      heavyCruiser: ['HMS Norfolk', 'HMS Dorsetshire', 'HMS Exeter', 'HMS Suffolk'],
      battleship: ['HMS King George V', 'HMS Rodney', 'HMS Warspite', 'HMS Duke of York'],
      submarine: ['HMS Upholder', 'HMS Tally-Ho', 'HMS Ursula', 'HMS Truant'],
      carrier: ['HMS Ark Royal', 'HMS Illustrious', 'HMS Victorious', 'HMS Formidable'],
    },
  },
  usn: {
    id: 'usn',
    name: 'US Navy',
    short: 'USN',
    hull: 0x5d6b78,
    superstructure: 0x7a8794,
    deck: 0x4d5560,
    shipNames: {
      destroyer: ['USS Fletcher', 'USS Johnston', 'USS Hoel', 'USS Laffey', 'USS Kidd', 'USS O’Bannon'],
      lightCruiser: ['USS Helena', 'USS Atlanta', 'USS Cleveland', 'USS Boise'],
      heavyCruiser: ['USS Indianapolis', 'USS Baltimore', 'USS Portland', 'USS Houston'],
      battleship: ['USS Iowa', 'USS Washington', 'USS South Dakota', 'USS Missouri'],
      submarine: ['USS Gato', 'USS Wahoo', 'USS Tang', 'USS Barb'],
      carrier: ['USS Enterprise', 'USS Yorktown', 'USS Hornet', 'USS Essex'],
    },
  },
  km: {
    id: 'km',
    name: 'Kriegsmarine',
    short: 'KM',
    hull: 0x7b8086,
    superstructure: 0x8f949a,
    deck: 0x8c7b62,
    shipNames: {
      destroyer: ['Z1 Leberecht Maass', 'Z21 Wilhelm Heidkamp', 'Z23', 'Z30', 'Z39', 'Z5 Paul Jacobi'],
      lightCruiser: ['Nürnberg', 'Leipzig', 'Emden', 'Köln'],
      heavyCruiser: ['Admiral Hipper', 'Prinz Eugen', 'Blücher', 'Seydlitz'],
      battleship: ['Bismarck', 'Tirpitz', 'Scharnhorst', 'Gneisenau'],
      submarine: ['U-47', 'U-99', 'U-96', 'U-552'],
      carrier: ['Graf Zeppelin', 'Peter Strasser', 'Flugzeugträger B', 'Weser'],
    },
  },
  ijn: {
    id: 'ijn',
    name: 'Japanische Marine',
    short: 'IJN',
    hull: 0x6e7378,
    superstructure: 0x838a90,
    deck: 0x8a7354,
    shipNames: {
      destroyer: ['Fubuki', 'Yukikaze', 'Shimakaze', 'Akizuki', 'Kagero', 'Amagiri'],
      lightCruiser: ['Jintsu', 'Agano', 'Sendai', 'Nagara'],
      heavyCruiser: ['Takao', 'Mogami', 'Tone', 'Myoko'],
      battleship: ['Nagato', 'Kongo', 'Mutsu', 'Ise'],
      submarine: ['I-19', 'I-58', 'I-168', 'I-26'],
      carrier: ['Akagi', 'Shokaku', 'Zuikaku', 'Hiryu'],
    },
  },
};

export const NATION_ORDER: readonly NationId[] = ['rn', 'usn', 'km', 'ijn'];

/** Spielerfarben zur Auswahl (Markierungen, Kielwasser-Ringe, UI). */
export const PLAYER_COLORS: readonly { name: string; hex: number }[] = [
  { name: 'Blau', hex: 0x3b82f6 },
  { name: 'Rot', hex: 0xef4444 },
  { name: 'Grün', hex: 0x22c55e },
  { name: 'Gelb', hex: 0xeab308 },
  { name: 'Violett', hex: 0xa855f7 },
  { name: 'Orange', hex: 0xf97316 },
];
