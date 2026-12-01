// Single product entry since the switch of 17 October 2026: the historical engine lives at tag `legacy-final`.
void import('./ui/App')
  .then((module) => module.mountNextApp())
  .catch(() => {
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = 'Impossible d’ouvrir cet atelier. / Unable to open this workshop.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Réessayer / Retry';
    retry.onclick = () => location.reload();
    document.body.replaceChildren(message, retry);
  });
