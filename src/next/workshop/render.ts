import type { Vec3 } from '../contracts';
import { MOCK_COLUMNS, MOCK_ROWS, type CpuParticles } from './backend';
import { waterHeight, type MockScene, type MockObject } from './scene';

export interface Camera2d { readonly scale: number; readonly left: number; readonly bottom: number }
export function cameraFor(width: number, height: number): Camera2d {
  const scale = Math.min((width - 36) / 4, (height - 130) / 2);
  return { scale: Math.max(1, scale), left: (width - 4 * scale) / 2, bottom: (height + 2 * scale) / 2 - 16 };
}
export const pointInTank = (camera: Camera2d, x: number, y: number): Vec3 => [(x - camera.left) / camera.scale, (camera.bottom - y) / camera.scale, 0];
export function hitObject(scene: MockScene, point: Vec3): MockObject | undefined {
  return scene.objects.slice().reverse().find(object => Math.hypot(object.positionMetres[0] - point[0], object.positionMetres[1] - point[1]) < 0.3);
}
function drawObject(ctx: CanvasRenderingContext2D, object: MockObject, wave: number, selected: boolean, preview?: Vec3) {
  const point = preview ?? object.positionMetres;
  ctx.save(); ctx.translate(point[0], -point[1] - wave * 0.65); ctx.lineWidth = 0.012;
  const material = object.material === 'wood' ? '#9c6b40' : object.material === 'steel' ? '#a9bec8' : '#ecc14d';
  ctx.fillStyle = material; ctx.strokeStyle = '#35505c';
  if (object.kind === 'duck') {
    ctx.beginPath(); ctx.ellipse(0, 0, 0.18, 0.105, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0.10, -0.11, 0.078, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#b96329'; ctx.beginPath(); ctx.moveTo(0.16, -0.115); ctx.lineTo(0.25, -0.075); ctx.lineTo(0.16, -0.07); ctx.fill();
    ctx.fillStyle = '#223d49'; ctx.beginPath(); ctx.arc(0.12, -0.13, 0.013, 0, Math.PI * 2); ctx.fill();
  } else if (object.kind === 'box') { ctx.fillRect(-0.13, -0.13, 0.26, 0.26); ctx.strokeRect(-0.13, -0.13, 0.26, 0.26); }
  else { ctx.beginPath(); ctx.arc(0, 0, 0.13, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  if (selected) { ctx.strokeStyle = '#f7fbfd'; ctx.lineWidth = 0.02; ctx.setLineDash([0.04, 0.03]); ctx.strokeRect(-0.28, -0.26, 0.58, 0.48); }
  ctx.restore();
}
/** Stylized CPU view, not SSFR/ray tracing or a reconstructed optical surface. */
export function drawWorkshop(ctx: CanvasRenderingContext2D, width: number, height: number, camera: Camera2d, scene: MockScene,
  particles: CpuParticles, cursor: Vec3, focused: boolean, selected: string | null, preview?: { id: string; position: Vec3 }) {
  ctx.fillStyle = '#dce6eb'; ctx.fillRect(0, 0, width, height);
  ctx.save(); ctx.translate(camera.left, camera.bottom); ctx.scale(camera.scale, camera.scale);
  ctx.fillStyle = '#c6d7de'; ctx.fillRect(-0.018, 0.025, 4.036, 0.035);
  ctx.fillStyle = '#eff5f7'; ctx.fillRect(0, -2, 4, 2);
  const surface: number[] = [];
  for (let i = 0; i < MOCK_COLUMNS; i++) surface.push(particles.positions[((MOCK_ROWS - 1) * MOCK_COLUMNS + i) * 4 + 1]);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -surface[0]);
  for (let i = 0; i < MOCK_COLUMNS; i++) ctx.lineTo(0.06 + i * 3.88 / (MOCK_COLUMNS - 1), -surface[i]);
  ctx.lineTo(4, -surface[MOCK_COLUMNS - 1]); ctx.lineTo(4, 0); ctx.closePath(); ctx.fillStyle = '#337f99'; ctx.fill();
  ctx.strokeStyle = '#c5eaf3'; ctx.lineWidth = 0.014; ctx.beginPath();
  surface.forEach((y, i) => { const x = 0.06 + i * 3.88 / (MOCK_COLUMNS - 1); if (i === 0) ctx.moveTo(x, -y); else ctx.lineTo(x, -y); }); ctx.stroke();
  if (scene.parameters['quality.preset'] !== 'low') {
    ctx.fillStyle = '#a7d5df'; ctx.globalAlpha = 0.4;
    const stride = scene.parameters['quality.preset'] === 'med' ? 2 : 1;
    for (let i = 0; i < particles.positions.length / 4; i += stride) {
      ctx.beginPath(); ctx.arc(particles.positions[i * 4], -particles.positions[i * 4 + 1], 0.006, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  for (const object of scene.objects) {
    const column = Math.max(0, Math.min(MOCK_COLUMNS - 1, Math.round(object.positionMetres[0] / 4 * (MOCK_COLUMNS - 1))));
    drawObject(ctx, object, surface[column] - waterHeight(scene), object.id === selected, preview?.id === object.id ? preview.position : undefined);
  }
  ctx.strokeStyle = '#6e929f'; ctx.lineWidth = 0.018; ctx.strokeRect(0, -2, 4, 2);
  if (focused) {
    ctx.strokeStyle = '#f9ffff'; ctx.lineWidth = 0.013; ctx.beginPath(); ctx.arc(cursor[0], -cursor[1], Number(scene.parameters['prototype.brushRadius']), 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cursor[0] - 0.05, -cursor[1]); ctx.lineTo(cursor[0] + 0.05, -cursor[1]); ctx.moveTo(cursor[0], -cursor[1] - 0.05); ctx.lineTo(cursor[0], -cursor[1] + 0.05); ctx.stroke();
  }
  ctx.restore();
}
