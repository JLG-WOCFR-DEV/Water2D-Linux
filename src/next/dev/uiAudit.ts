import axe from 'axe-core';

/** Explicit dev-only control; axe is excluded from the production shell import graph. */
export function attachAudit() {
  const region = document.createElement('section');
  region.className = 'ui-audit';
  region.setAttribute('aria-label', 'Audit de développement');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ui-button ui-secondary';
  button.textContent = 'Exécuter axe';
  const output = document.createElement('pre');
  output.id = 'ui-audit-result';
  output.setAttribute('role', 'status');
  const run = async () => {
    if (button.disabled) return;
    button.disabled = true;
    output.textContent = 'Audit en cours…';
    try {
      // Inspect the settled overlay, including its contrast, rather than the first translucent frame.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => {})),
      );
      const result = await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      });
      output.textContent = JSON.stringify(
        {
          version: axe.version,
          url: location.href,
          width: innerWidth,
          height: innerHeight,
          theme: document.documentElement.dataset.theme,
          language: document.documentElement.lang,
          overflow: document.documentElement.scrollWidth > innerWidth,
          violations: result.violations,
          incomplete: result.incomplete.map((item) => ({
            id: item.id,
            nodes: item.nodes.map((node) => ({
              target: node.target,
              html: node.html,
              summary: node.failureSummary,
              checks: node.any.map((check) => ({ id: check.id, data: check.data, message: check.message })),
            })),
          })),
          passes: result.passes.length,
        },
        null,
        2,
      );
    } catch (error) {
      output.textContent = JSON.stringify({ error: String(error) });
    } finally {
      button.disabled = false;
    }
  };
  button.onclick = run;
  document.addEventListener(
    'toggle',
    (event) => {
      const target = event.target;
      if (
        (target instanceof HTMLDialogElement && target.open) ||
        (target instanceof HTMLElement && target.hasAttribute('popover') && target.matches(':popover-open'))
      )
        void run();
    },
    true,
  );
  region.append(button, output);
  (document.querySelector('.ui-guide') ?? document.body).append(region);
}
