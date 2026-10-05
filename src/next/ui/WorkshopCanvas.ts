import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Vec3 } from '../contracts';
import type { WorkshopModel } from '../workshop/model';
import { boundedPosition } from '../workshop/scene';
import { cameraFor, drawWorkshop, hitObject, pointInTank } from '../workshop/render';
import { say } from './state';

export function WorkshopCanvas({ model, onSelect, onEdit, onFault }: { model: WorkshopModel; onSelect(): void; onEdit(): void; onFault(): void }) {
  const element = useRef<HTMLCanvasElement>(null), cursor = useRef<Vec3>([2, 1.15, 0]), drag = useRef<{ id: string; position: Vec3 } | null>(null);
  const focused = useRef(false), callbacks = useRef({ onSelect, onEdit, onFault }); callbacks.current = { onSelect, onEdit, onFault };
  const activePointer = useRef<number | null>(null);
  useEffect(() => {
    const canvas = element.current!, ctx = canvas.getContext('2d'); if (!ctx) { callbacks.current.onFault(); return; }
    const diagnostics = import.meta.env.DEV && new URLSearchParams(location.search).has('audit');
    let animation = 0, previous = 0, debt = 0, stopped = false, width = 1, height = 1, epoch = model.backend.revision.epoch;
    const resize = () => { const box = canvas.getBoundingClientRect(); width = box.width; height = box.height; const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); };
    const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
    const visibility = () => { previous = 0; }; document.addEventListener('visibilitychange', visibility);
    const frame = (now: number) => {
      if (stopped) return;
      try {
        if (epoch !== model.backend.revision.epoch) { epoch = model.backend.revision.epoch; debt = 0; previous = 0; }
        if (!document.hidden && model.running.peek() && previous) { debt += (now - previous) / 1000; debt = model.consumeTime(debt); }
        previous = now;
        const lease = model.backend.acquireCpuParticles(); if (!lease.ok) throw Error(lease.detail);
        try { const view = lease.value.read(); if (!view.ok) throw Error(view.detail);
          drawWorkshop(ctx, width, height, cameraFor(width, height), model.scene.peek(), view.value, cursor.current, focused.current, model.selected.peek(), drag.current ?? undefined);
          if (diagnostics) { canvas.dataset.prototypeTick = String(view.value.tick); canvas.dataset.prototypeEnergy = String(view.value.velocities.reduce((sum, value) => sum + value * value, 0)); }
        } finally { lease.value.release(); }
      } catch { stopped = true; callbacks.current.onFault(); return; }
      animation = requestAnimationFrame(frame);
    };
    animation = requestAnimationFrame(frame);
    return () => { stopped = true; cancelAnimationFrame(animation); observer.disconnect(); document.removeEventListener('visibilitychange', visibility); };
  }, [model]);
  const position = (event: PointerEvent): Vec3 => {
    const box = element.current!.getBoundingClientRect(), point = pointInTank(cameraFor(box.width, box.height), event.clientX - box.left, event.clientY - box.top);
    return point;
  };
  const apply = (point: Vec3) => {
    const tool = model.tool.peek(), object = hitObject(model.scene.peek(), point);
    if (tool === 'stir') model.impulse(point);
    else if (tool === 'pour') { model.pour(point); callbacks.current.onEdit(); }
    else if (tool === 'add') { if (model.add('duck', point)) callbacks.current.onEdit(); }
    else if (tool === 'material' && object) { model.material(object.id, model.brushMaterial.peek()); callbacks.current.onEdit(); }
    else if (object) { model.selected.value = object.id; callbacks.current.onSelect(); }
  };
  return h('canvas', { ref: element, class: 'ui-water-canvas', tabIndex: 0, role: 'img',
    'aria-label': say('Bassin interactif de démonstration', 'Interactive demonstration tank'), 'aria-describedby': 'workshop-keyboard workshop-summary',
    onFocus: () => { focused.current = true; }, onBlur: () => { focused.current = false; },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const steps: Record<string, readonly [number, number]> = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] };
      if (steps[event.key]) { event.preventDefault(); cursor.current = boundedPosition(cursor.current[0] + steps[event.key][0], cursor.current[1] + steps[event.key][1]); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); apply(cursor.current); }
    },
    onPointerDown: (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || activePointer.current !== null) return;
      const point = position(event); if (point[0] < 0 || point[0] > 4 || point[1] < 0 || point[1] > 2) return;
      event.preventDefault(); element.current!.focus(); cursor.current = boundedPosition(point[0], point[1]);
      activePointer.current = event.pointerId; element.current!.setPointerCapture(event.pointerId);
      const object = hitObject(model.scene.peek(), cursor.current);
      if (model.tool.peek() === 'grab' && object) { model.selected.value = object.id; drag.current = { id: object.id, position: object.positionMetres }; }
      else apply(cursor.current);
    },
    onPointerMove: (event: PointerEvent) => {
      if (activePointer.current !== event.pointerId) return;
      const point = position(event); cursor.current = boundedPosition(point[0], point[1]);
      if (drag.current) drag.current = { ...drag.current, position: cursor.current };
      else if (model.tool.peek() === 'stir') model.impulse(cursor.current);
    },
    onPointerUp: (event: PointerEvent) => {
      if (activePointer.current !== event.pointerId) return;
      if (drag.current) { model.move(drag.current.id, drag.current.position); drag.current = null; callbacks.current.onEdit(); }
      activePointer.current = null;
      if (element.current!.hasPointerCapture(event.pointerId)) element.current!.releasePointerCapture(event.pointerId);
    }, onPointerCancel: (event: PointerEvent) => { if (activePointer.current === event.pointerId) { activePointer.current = null; drag.current = null; } },
    onLostPointerCapture: (event: PointerEvent) => { if (activePointer.current === event.pointerId) { activePointer.current = null; drag.current = null; } },
  }, say('Utilisez les commandes de l’atelier pour manipuler ce bassin.', 'Use the workshop controls to manipulate this tank.'));
}
