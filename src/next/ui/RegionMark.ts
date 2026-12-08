import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Aabb, Vec3 } from '../contracts/common';
import type { LiquidRuntime } from '../liquid/runtime';

/**
 * P18 Plage: where the challenge counts the water, outlined on the canvas (the face of its region towards the viewer),
 * so that « la ligne sur la plage » is seen. A mark, not a control; it follows the view every frame.
 */
export function RegionMark({
  runtime,
  ready,
  region,
  levelMetres,
}: {
  runtime: LiquidRuntime | null;
  ready: boolean;
  region: Aabb;
  /** Le canard sous le jet: the region's horizontal outline at this height (the water surface), not its side face. */
  levelMetres?: number;
}) {
  const svg = useRef<SVGSVGElement>(null),
    shape = useRef<SVGPolygonElement>(null);
  useEffect(() => {
    if (!runtime || !ready) return;
    let frame = 0;
    const loop = () => {
      const canvas = svg.current?.closest('main')?.querySelector('canvas'),
        main = canvas?.closest('main');
      if (canvas && main && svg.current && shape.current) {
        const rect = canvas.getBoundingClientRect(),
          origin = main.getBoundingClientRect();
        svg.current.style.transform = `translate(${rect.left - origin.left}px, ${rect.top - origin.top}px)`;
        svg.current.setAttribute('width', String(rect.width));
        svg.current.setAttribute('height', String(rect.height));
        // The face nearest the eye along z: the viewer looks at the channel from its side.
        const z =
          runtime.camera.eye[2] >= (region.min[2] + region.max[2]) / 2 ? region.max[2] : region.min[2];
        const corners = (
          levelMetres === undefined
            ? ([
                [region.min[0], region.min[1], z],
                [region.max[0], region.min[1], z],
                [region.max[0], region.max[1], z],
                [region.min[0], region.max[1], z],
              ] as const)
            : ([
                [region.min[0], levelMetres, region.min[2]],
                [region.max[0], levelMetres, region.min[2]],
                [region.max[0], levelMetres, region.max[2]],
                [region.min[0], levelMetres, region.max[2]],
              ] as const)
        ).map((point) => runtime.screenPoint([...point] as unknown as Vec3));
        if (corners.every(Boolean)) {
          shape.current.setAttribute('points', corners.map((p) => `${p![0]},${p![1]}`).join(' '));
          svg.current.style.visibility = '';
        } else svg.current.style.visibility = 'hidden';
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [runtime, ready, region, levelMetres]);
  return h(
    'svg',
    { ref: svg, class: 'liquid-region-mark', 'aria-hidden': true },
    h('polygon', { ref: shape }),
  );
}
