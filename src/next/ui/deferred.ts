import { h, type ComponentType, type VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/**
 * A4: a part of the workshop that is not in its first image (a menu's panel, the object inspector), split out of the
 * workshop chunk by `import()`. It is fetched once `active` turns true (the water is on screen, or the menu was
 * opened) and renders nothing until then, or if the fetch fails.
 */
export interface Deferred<P> {
  (props: P & { readonly active: boolean }): VNode | null;
  /** Starts the fetch; the same promise for every caller. */
  preload(): Promise<ComponentType<P> | null>;
}

export function deferred<P extends object>(load: () => Promise<ComponentType<P>>): Deferred<P> {
  let loaded: ComponentType<P> | null = null,
    pending: Promise<ComponentType<P> | null> | null = null;
  const preload = () =>
    (pending ??= load().then(
      (component) => (loaded = component),
      () => {
        pending = null;
        return null;
      },
    ));
  function DeferredPart(props: P & { readonly active: boolean }): VNode | null {
    const [component, setComponent] = useState<ComponentType<P> | null>(() => loaded);
    useEffect(() => {
      if (component || !props.active) return;
      let mounted = true;
      void preload().then((value) => {
        if (mounted && value) setComponent(() => value);
      });
      return () => {
        mounted = false;
      };
    }, [props.active, component]);
    if (!component) return null;
    const { active: _active, ...rest } = props;
    return h(component as ComponentType<object>, rest);
  }
  return Object.assign(DeferredPart, { preload });
}
