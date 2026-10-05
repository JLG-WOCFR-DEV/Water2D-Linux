import { useNextRoute } from './ui/navigation';

if (useNextRoute(location.search, location.hash)) {
  // Legacy DOM and CSS never initialize a runtime on the next route.
  document.querySelectorAll('head style').forEach(element => element.remove());
  document.body.replaceChildren();
  void import('./entry').catch(() => {
    const message = document.createElement('p'); message.setAttribute('role', 'alert'); message.textContent = 'Impossible d’ouvrir cet atelier. / Unable to open this workshop.';
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Réessayer / Retry'; retry.onclick = () => location.reload();
    document.body.replaceChildren(message, retry);
  });
} else void import('../boot');
