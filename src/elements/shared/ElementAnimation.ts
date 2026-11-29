import * as THREE from 'three';
import {
  AnimationLoopMode,
  EasingFn,
  EasingName,
  ElementAnimationController,
  Vec3Tuple,
} from './AnimationCore';

export type TransformProperty = 'position' | 'rotation' | 'scale';

export interface ObjectTransformTrackOptions {
  name: string;
  object: THREE.Object3D;
  property: TransformProperty;
  from: Vec3Tuple;
  to: Vec3Tuple;
  duration: number;
  delay?: number;
  loop?: AnimationLoopMode;
  easing?: EasingName | EasingFn;
  autoPlay?: boolean;
  speed?: number;
  onComplete?: () => void;
}

/**
 * Binds an ElementAnimationController track directly to a Three.js Object3D's
 * position, rotation, or scale without allocating per frame.
 */
export function bindObjectTransformTrack(
  controller: ElementAnimationController,
  options: ObjectTransformTrackOptions
): ElementAnimationController {
  const { object, property } = options;
  return controller.addTrack({
    name: options.name,
    from: options.from,
    to: options.to,
    duration: options.duration,
    delay: options.delay,
    loop: options.loop,
    easing: options.easing,
    autoPlay: options.autoPlay,
    speed: options.speed,
    onComplete: options.onComplete,
    onUpdate: (val) => {
      if (property === 'position') {
        object.position.set(val[0], val[1], val[2]);
      } else if (property === 'rotation') {
        object.rotation.set(val[0], val[1], val[2]);
      } else {
        object.scale.set(val[0], val[1], val[2]);
      }
    },
  });
}

export function transitionObjectTransform(
  controller: ElementAnimationController,
  name: string,
  object: THREE.Object3D,
  property: TransformProperty,
  target: Vec3Tuple,
  duration: number,
  easing: EasingName | EasingFn = 'easeInOutCubic'
): ElementAnimationController {
  return controller.transitionTo(name, target, duration, easing, (val) => {
    if (property === 'position') {
      object.position.set(val[0], val[1], val[2]);
    } else if (property === 'rotation') {
      object.rotation.set(val[0], val[1], val[2]);
    } else {
      object.scale.set(val[0], val[1], val[2]);
    }
  });
}
