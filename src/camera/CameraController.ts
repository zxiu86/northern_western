import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CameraPose, NeighborhoodId, RegionId, WorldPosition } from '../api/APIContract';
import { NEIGHBORHOODS, REGIONS } from '../data/worldConfig';

const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();

export type CinematicStateListener = (active: boolean, ownerId: string | null) => void;

export class CameraController {
  public readonly controls: OrbitControls;
  private transitionActive = false;
  private readonly defaultPosition = new THREE.Vector3(0, 390, 580);
  private readonly defaultTarget = new THREE.Vector3(0, 0, 10);
  private readonly defaultFov = 46;

  private cinematicOwnerId: string | null = null;
  private onCinematicInterrupt?: () => void;
  private readonly cinematicListeners = new Set<CinematicStateListener>();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    private readonly isSoftwareGl: boolean
  ) {
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = !isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.68;
    this.controls.panSpeed = 0.85;
    this.controls.zoomSpeed = 0.9;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 1850;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.08;

    // Comfortable mobile touch mapping
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Cancel scripted transitions & cinematic control immediately when user takes control
    this.controls.addEventListener('start', () => {
      this.transitionActive = false;
      this.interruptCinematic();
    });

    this.camera.position.copy(this.defaultPosition);
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();
  }

  public acquireCinematic(ownerId: string, onUserInterrupt?: () => void): boolean {
    if (this.cinematicOwnerId && this.cinematicOwnerId !== ownerId) {
      const prevInterrupt = this.onCinematicInterrupt;
      this.cinematicOwnerId = null;
      this.onCinematicInterrupt = undefined;
      prevInterrupt?.();
    }
    this.transitionActive = false;
    this.cinematicOwnerId = ownerId;
    this.onCinematicInterrupt = onUserInterrupt;
    this.controls.enableDamping = false;
    this.controls.minDistance = 1.2;
    this.controls.minPolarAngle = 0.001;
    this.controls.maxPolarAngle = Math.PI - 0.05;
    this.notifyCinematicListeners();
    return true;
  }

  public releaseCinematic(ownerId: string, restorePose?: CameraPose | null): void {
    if (this.cinematicOwnerId !== ownerId) return;
    this.cinematicOwnerId = null;
    this.onCinematicInterrupt = undefined;
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.minDistance = 12;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.08;
    if (Math.abs(this.camera.near - 1.0) > 0.01) {
      this.camera.near = 1.0;
      this.camera.updateProjectionMatrix();
    }

    if (restorePose) {
      _desiredPos.set(restorePose.position.x, restorePose.position.y, restorePose.position.z);
      _desiredTarget.set(restorePose.target.x, restorePose.target.y, restorePose.target.z);
      this.flyTo(_desiredPos, _desiredTarget);
    } else {
      this.controls.update();
    }
    this.notifyCinematicListeners();
  }

  public setCinematicPose(ownerId: string, pose: CameraPose): boolean {
    if (this.cinematicOwnerId !== ownerId) return false;
    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.controls.target.set(pose.target.x, pose.target.y, pose.target.z);
    const desiredNear = pose.position.y < 1.5 ? 0.35 : 1.0;
    const fovChanged =
      typeof pose.fov === 'number' && Math.abs(this.camera.fov - pose.fov) > 0.02;
    const nearChanged = Math.abs(this.camera.near - desiredNear) > 0.01;
    if (fovChanged && typeof pose.fov === 'number') {
      this.camera.fov = THREE.MathUtils.clamp(pose.fov, 24, 78);
    }
    if (nearChanged) {
      this.camera.near = desiredNear;
    }
    if (fovChanged || nearChanged) {
      this.camera.updateProjectionMatrix();
    }
    this.controls.enableDamping = false;
    this.controls.update();
    return true;
  }

  public getCameraPose(): CameraPose {
    return {
      position: {
        x: this.camera.position.x,
        y: this.camera.position.y,
        z: this.camera.position.z,
      },
      target: {
        x: this.controls.target.x,
        y: this.controls.target.y,
        z: this.controls.target.z,
      },
      fov: this.camera.fov,
      aspect: this.camera.aspect,
    };
  }

  public isCinematicOwner(ownerId: string): boolean {
    return this.cinematicOwnerId === ownerId;
  }

  public isTransitioning(): boolean {
    return this.transitionActive;
  }

  public getActiveCinematicOwner(): string | null {
    return this.cinematicOwnerId;
  }

  public subscribeCinematicState(listener: CinematicStateListener): () => void {
    this.cinematicListeners.add(listener);
    return () => {
      this.cinematicListeners.delete(listener);
    };
  }

  private interruptCinematic(): void {
    if (!this.cinematicOwnerId) return;
    const cb = this.onCinematicInterrupt;
    this.cinematicOwnerId = null;
    this.onCinematicInterrupt = undefined;
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.minDistance = 12;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.08;
    if (Math.abs(this.camera.near - 1.0) > 0.01) {
      this.camera.near = 1.0;
      this.camera.updateProjectionMatrix();
    }
    cb?.();
    this.notifyCinematicListeners();
  }

  private notifyCinematicListeners(): void {
    const active = Boolean(this.cinematicOwnerId);
    for (const listener of this.cinematicListeners) {
      listener(active, this.cinematicOwnerId);
    }
  }

  public reset(): void {
    this.flyTo(this.defaultPosition, this.defaultTarget);
  }

  public focusRegion(region: RegionId): void {
    const def = REGIONS.find((r) => r.id === region);
    if (!def) return;
    _desiredPos.set(def.cameraPosition.x, def.cameraPosition.y, def.cameraPosition.z);
    _desiredTarget.set(def.cameraFocus.x, def.cameraFocus.y, def.cameraFocus.z);
    this.flyTo(_desiredPos, _desiredTarget);
  }

  public focusNeighborhood(neighborhoodId: NeighborhoodId): void {
    const def = NEIGHBORHOODS.find((n) => n.id === neighborhoodId);
    if (!def) return;
    const cx = (def.bounds.minX + def.bounds.maxX) / 2;
    const cz = (def.bounds.minZ + def.bounds.maxZ) / 2;
    _desiredPos.set(def.cameraPosition.x, def.cameraPosition.y, def.cameraPosition.z);
    _desiredTarget.set(cx, def.elevation + 2, cz);
    this.flyTo(_desiredPos, _desiredTarget);
  }

  public focusPosition(pos: WorldPosition, distance = 22, rotationY = 0): void {
    const frontX = Math.sin(rotationY);
    const frontZ = Math.cos(rotationY);
    const rightX = Math.cos(rotationY);
    const rightZ = -Math.sin(rotationY);
    _desiredPos.set(
      pos.x + frontX * distance * 0.88 + rightX * distance * 0.42,
      pos.y + distance * 0.56,
      pos.z + frontZ * distance * 0.88 + rightZ * distance * 0.42
    );
    _desiredTarget.set(pos.x, pos.y + 1.8, pos.z);
    this.flyTo(_desiredPos, _desiredTarget);
  }

  public flyTo(position: THREE.Vector3, target: THREE.Vector3): void {
    this.interruptCinematic();
    _desiredPos.copy(position);
    _desiredTarget.copy(target);
    if (this.isSoftwareGl) {
      this.camera.position.copy(_desiredPos);
      this.controls.target.copy(_desiredTarget);
      this.transitionActive = false;
      this.controls.update();
      return;
    }
    this.transitionActive = true;
  }

  public update(deltaSeconds: number): void {
    if (!this.cinematicOwnerId && Math.abs(this.camera.fov - this.defaultFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.defaultFov, 5.5, deltaSeconds);
      this.camera.updateProjectionMatrix();
    }

    if (this.transitionActive) {
      const lambda = 4.8;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _desiredPos.x, lambda, deltaSeconds);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _desiredPos.y, lambda, deltaSeconds);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _desiredPos.z, lambda, deltaSeconds);

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _desiredTarget.x, lambda, deltaSeconds);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _desiredTarget.y, lambda, deltaSeconds);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _desiredTarget.z, lambda, deltaSeconds);

      if (
        this.camera.position.distanceTo(_desiredPos) < 0.2 &&
        this.controls.target.distanceTo(_desiredTarget) < 0.2
      ) {
        this.camera.position.copy(_desiredPos);
        this.controls.target.copy(_desiredTarget);
        this.transitionActive = false;
      }
    }

    // Clamp manual pan target within 2 km² playable bounds so user never gets lost in void
    if (!this.cinematicOwnerId) {
      this.controls.target.x = THREE.MathUtils.clamp(this.controls.target.x, -820, 820);
      this.controls.target.y = THREE.MathUtils.clamp(this.controls.target.y, -2, 85);
      this.controls.target.z = THREE.MathUtils.clamp(this.controls.target.z, -660, 660);
    }

    this.controls.update();
  }

  public dispose(): void {
    this.cinematicOwnerId = null;
    this.onCinematicInterrupt = undefined;
    this.cinematicListeners.clear();
    this.controls.dispose();
  }
}
