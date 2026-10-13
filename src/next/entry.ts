import { useNextRoute } from './ui/navigation';

// Build helpers can share this module with legacy. Only an explicit next route loads the UI.
if (useNextRoute(location.search, location.hash)) {
  void import('./ui/App').then(module => module.mountNextApp()).catch(() => {
    const message = document.createElement('p'); message.setAttribute('role', 'alert');
    message.textContent = 'Impossible d’ouvrir cet atelier. / Unable to open this workshop.';
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Réessayer / Retry'; retry.onclick = () => location.reload();
    document.body.replaceChildren(message, retry);
  });
}
