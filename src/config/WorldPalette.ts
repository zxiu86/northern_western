/**
 * WorldPalette — Centralized, Extensible Color & Material Token System
 * ---------------------------------------------------------------------------
 * Natural, harmonious, low-saturation Mediterranean/river-valley palette for
 * River City terrains, infrastructure, civic buildings, foliage, and security.
 *
 * Future custom elements can import `WORLD_PALETTE` directly to stay visually
 * coherent with the world lighting, materials, and atmosphere.
 */

export const WORLD_PALETTE = {
  terrain: {
    meadowBase: '#5d8452',
    meadowRich: '#527948',
    meadowHighlight: '#6b915c',
    highlandMeadow: '#4a7044',
    bankMoss: '#526e4a',
    riverSilt: '#324d49',
    coastalRockLight: '#6e766b',
    coastalRockDark: '#5b6359',
    defaultRoughness: 0.96,
  },

  water: {
    deepChannel: '#1b5f73',
    nightChannel: '#123e54',
    overcastChannel: '#295763',
    sunsetChannel: '#1c4d66',
    retainingStone: '#626b61',
    esplanadeStone: '#828a80',
  },

  roads: {
    highwayAsphalt: '#2b313a',
    arterialAsphalt: '#323842',
    collectorAsphalt: '#3e4550',
    localAsphalt: '#4a525e',
    roundaboutAsphalt: '#363d47',
    curbConcrete: '#90978e',
    medianBarrier: '#b8beb6',
    edgeLine: '#dce3ea',
    laneDash: '#cdd6df',
    centerAmber: '#d99a3a',
    islandGrass: '#58804e',
  },

  architecture: {
    limestonePlaster: '#ddd7cc',
    sandstonePlaster: '#d6bfa2',
    warmOchre: '#caa276',
    sageStucco: '#9fb09c',
    slateTrim: '#34414f',
    espressoWood: '#5c3d28',
    terracottaRoof: '#8c4b39',
    plinthStone: '#716e67',
    agedBrass: '#c49a4c',
    architecturalSteel: '#475569',
    polishedSteel: '#cfd6dc',
    bridgePylonConcrete: '#e4e6e0',
    bridgeCableSteel: '#cbd5e1',
    windowGlassTint: '#c8dfea',
    residentialStucco: [
      '#ddd6ca',
      '#d5c7b2',
      '#cad2c5',
      '#d9cbb8',
      '#cfd8dc',
      '#dfd3c3',
    ],
    residentialAccents: [
      '#5c3d28',
      '#34414f',
      '#8c4b39',
      '#4f6454',
      '#6d5440',
    ],
  },

  foliage: {
    baseFoliage: '#467443',
    palmFrond: '#4e8249',
    cypressNeedle: '#3a6244',
    oakLeaf: '#4c7947',
    pineNeedle: '#375c3f',
    barkWarm: '#785a41',
    barkDark: '#5b412e',
  },

  security: {
    checkpointConcrete: '#96988f',
    checkpointBarrierRed: '#b4483e',
    checkpointBarrierWhite: '#e6e4de',
    gateSteel: '#424b54',
    armorOliveDrab: '#555d47',
    armorDarkTrim: '#2d3328',
    soldierUniform: '#4f5a44',
    soldierGear: '#353b2e',
  },

  lighting: {
    daylight: {
      sunColor: '#fff4de',
      ambientSkyColor: '#cde3fa',
      ambientGroundColor: '#486642',
      fillColor: '#bed6ee',
      skyTopColor: '#669fd8',
      skyHorizonColor: '#b9d6ea',
      skyGroundBounceColor: '#56754d',
      fogColor: '#bad6e8',
    },
    sunset: {
      sunColor: '#ff9c54',
      ambientSkyColor: '#d98ea2',
      ambientGroundColor: '#3d3328',
      fillColor: '#6f8ac2',
      skyTopColor: '#263c6e',
      skyHorizonColor: '#ec925e',
      skyGroundBounceColor: '#483b2e',
      fogColor: '#e0956a',
    },
    moonlight: {
      sunColor: '#9ec0f5',
      ambientSkyColor: '#4368a3',
      ambientGroundColor: '#233329',
      fillColor: '#5d7eb5',
      skyTopColor: '#101c36',
      skyHorizonColor: '#1d2f52',
      skyGroundBounceColor: '#223127',
      fogColor: '#1c2e4f',
    },
    overcast: {
      sunColor: '#e5ecf3',
      ambientSkyColor: '#c9d5e0',
      ambientGroundColor: '#4a604d',
      fillColor: '#c1ceda',
      skyTopColor: '#8ca0b3',
      skyHorizonColor: '#c2cfd9',
      skyGroundBounceColor: '#50624f',
      fogColor: '#c0cdd7',
    },
  },
} as const;

export type WorldPalette = typeof WORLD_PALETTE;
