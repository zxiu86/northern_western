import { ElementManifest, NeighborhoodId, RegionId } from '../api/APIContract';
import { ASSIST_ELEMENT_CATALOG, SeedElementBlueprint } from './ElementRegistry';

export interface FollowerRecord {
  name: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  color?: string;
  size?: 'small' | 'medium' | 'large';
}

export interface CustomElementSubmissionInput {
  id?: string;
  type: string;
  name: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  variant?: string;
  color?: string;
  accentColor?: string;
  size?: 'small' | 'medium' | 'large';
  requestedZone?: string;
  requestedCoordinates?: { x: number; z: number };
  source?: string;
}

/**
 * ElementLoader — Manifest Preparation & Follower House Builder
 * ---------------------------------------------------------------------------
 * Converts high-level blueprints and follower records into strict WorldAPI
 * ElementManifest payloads using implementations registered in Assist.
 */
export class ElementLoader {
  public buildFromBlueprint(blueprint: SeedElementBlueprint): ElementManifest {
    const descriptor = ASSIST_ELEMENT_CATALOG[blueprint.type];
    if (!descriptor) {
      throw new Error(`Assist ElementLoader: unregistered element type "${blueprint.type}".`);
    }

    return {
      id: blueprint.id,
      type: descriptor.type,
      name: blueprint.name,
      region: blueprint.region,
      neighborhood: blueprint.neighborhood,
      variant: blueprint.variant || descriptor.defaultVariant,
      footprint: { ...descriptor.defaultFootprint },
      implementation: descriptor.factory,
      settings: {
        size: blueprint.size || 'medium',
        color: blueprint.color || descriptor.defaultColor,
        accentColor: blueprint.accentColor || descriptor.defaultAccentColor,
      },
      metadata: {
        createdBy: 'assist-seed',
        source: blueprint.source,
        version: '1.0.0',
      },
      animation: {
        riseOnMount: true,
        ambientMotion: true,
        speed: 1,
      },
      interaction: {
        selectable: true,
        focusZoomDistance: 16,
        description: descriptor.description,
      },
    };
  }

  public buildFromSubmission(input: CustomElementSubmissionInput): ElementManifest {
    const descriptor = ASSIST_ELEMENT_CATALOG[input.type];
    if (!descriptor) {
      throw new Error(`Assist ElementLoader: unknown plugin type "${input.type}".`);
    }

    const safeSlug = (input.name || input.type)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || input.type;

    const id = input.id?.trim() || `${input.type}-${safeSlug}-${Date.now().toString(36).slice(-4)}`;

    return {
      id,
      type: descriptor.type,
      name: input.name.trim(),
      region: input.region,
      neighborhood: input.neighborhood,
      variant: input.variant || descriptor.defaultVariant,
      footprint: { ...descriptor.defaultFootprint },
      requestedZone: input.requestedZone,
      requestedCoordinates: input.requestedCoordinates,
      implementation: descriptor.factory,
      settings: {
        size: input.size || 'medium',
        color: input.color || descriptor.defaultColor,
        accentColor: input.accentColor || descriptor.defaultAccentColor,
      },
      metadata: {
        createdBy: 'assist-user',
        source: input.source || `Submitted via Assist Hub to ${input.neighborhood}`,
        version: '1.0.0',
      },
      animation: {
        riseOnMount: true,
        ambientMotion: true,
        speed: 1,
      },
      interaction: {
        selectable: true,
        focusZoomDistance: 16,
        description: descriptor.description,
      },
    };
  }

  public buildFollowerHouseManifest(follower: FollowerRecord): ElementManifest {
    const descriptor = ASSIST_ELEMENT_CATALOG['house'];
    if (!descriptor) {
      throw new Error('Assist ElementLoader: "house" plugin is missing from ASSIST_ELEMENT_CATALOG.');
    }

    const slug = follower.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const deterministicId = `follower-house-${slug || 'resident'}`;

    return {
      id: deterministicId,
      type: 'house',
      name: `${follower.name}'s House`,
      region: follower.region,
      neighborhood: follower.neighborhood,
      variant: follower.region === 'north' ? 'gabled-stone' : 'terracotta-courtyard',
      footprint: { ...descriptor.defaultFootprint },
      implementation: descriptor.factory,
      settings: {
        size: follower.size || 'medium',
        color: follower.color || descriptor.defaultColor,
        accentColor: follower.region === 'north' ? '#475569' : '#b4533c',
      },
      metadata: {
        createdBy: 'follower-automation',
        followerName: follower.name,
        source: `Auto-generated residence for follower ${follower.name}`,
      },
      animation: {
        riseOnMount: true,
        ambientMotion: true,
      },
      interaction: {
        selectable: true,
        focusZoomDistance: 15,
        description: `Automated follower home belonging to ${follower.name}.`,
      },
    };
  }
}
