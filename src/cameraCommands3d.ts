import { camBasis, type Vec3 } from './camera3d';
import { recenterCamera3D, setCameraMode3D, type CameraPose3D, type CameraTank3D } from './navigation3d';

/**
 * Commandes C7 destinées à G7. Recentrer existe déjà dans l’UI ;
 * focus et sortie d’immersion n’ajoutent pas de collision avec les objets.
 */
export type RecenterCameraCommand3D = { kind: 'recenter' };
export type ExitImmersionCommand3D = { kind: 'exit-immersion' };
export type FocusObjectCommand3D = { kind: 'focus'; x: number; y: number; z: number; radius?: number };

export type CameraCommand3D = RecenterCameraCommand3D | ExitImmersionCommand3D | FocusObjectCommand3D;

export function applyCameraCommand3D(
  pose: CameraPose3D,
  command: CameraCommand3D,
  tank: CameraTank3D,
  aspect: number,
): void {
  if (command.kind === 'recenter') {
    recenterCamera3D(pose, tank, aspect);
    return;
  }
  if (command.kind === 'exit-immersion') {
    setCameraMode3D(pose, 'orbit');
    return;
  }
  focusObject3D(pose, [command.x, command.y, command.z], command.radius ?? 30);
}

/** Sort de Nager sans téléporter l’œil (même base que F). */
export function exitImmersion3D(pose: CameraPose3D): void {
  setCameraMode3D(pose, 'orbit');
}

/**
 * Cadre un objet depuis l’œil courant : l’œil ne saute pas, le regard vise le point,
 * Nager se termine. Utile depuis l’immersion et depuis la liste d’objets cachés.
 */
export function focusObject3D(pose: CameraPose3D, point: Vec3, radius = 30): void {
  const { eye } = camBasis(pose.yaw, pose.pitch, pose.dist, pose.target, pose.flyEye);
  const dx = point[0] - eye[0];
  const dy = point[1] - eye[1];
  const dz = point[2] - eye[2];
  const dist = Math.hypot(dx, dy, dz);
  const minDist = Math.max(120, radius * 6);
  pose.target = [point[0], point[1], point[2]];
  pose.flyEye = null;
  if (!(dist > 1) || !Number.isFinite(dist)) {
    pose.dist = minDist;
    return;
  }
  pose.dist = Math.min(5000, Math.max(minDist, dist));
  pose.yaw = Math.atan2(eye[0] - point[0], eye[2] - point[2]);
  pose.pitch = Math.min(1.32, Math.max(-1.45, Math.asin(Math.min(1, Math.max(-1, (point[1] - eye[1]) / dist)))));
}
