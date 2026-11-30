const $ = id => document.getElementById(id);
const api = window.pipUpdates;
const progress = $('progress');
const primary = $('primary');
const dismiss = $('dismiss');
const status = $('status');
const detail = $('detail');
let primaryCommand;

const errorCopy = {
  check: ['Recherche impossible', 'Vérifie ta connexion, puis relance la recherche.'],
  download: ['Téléchargement interrompu', 'Vérifie ta connexion, puis réessaie.'],
  install: ['Installation impossible à lancer', 'Relance la recherche pour préparer à nouveau l’installation.'],
};

function render(state) {
  studio.applyAccent(state.accent);
  document.documentElement.dataset.status = state.status;
  $('installed').textContent = state.installedVersion;
  const version = state.version ? 'Version ' + state.version : 'Nouvelle version';
  const busy = ['checking', 'downloading', 'installing'].includes(state.status);
  progress.hidden = !busy;
  const value = state.status === 'downloading' ? state.progress : null;
  if (value === null) progress.removeAttribute('value');
  else progress.value = value;
  $('percent').textContent = value === null ? '' : value + ' %';
  primaryCommand = null;
  let title, message, action;

  switch (state.status) {
    case 'disabled':
      title = 'Mises à jour indisponibles';
      message = 'La mise à jour intégrée est disponible avec la version installée de PiP Browser.';
      break;
    case 'checking':
      title = 'Recherche d’une nouvelle version…';
      message = 'Tu peux continuer à utiliser PiP Browser pendant la recherche.';
      break;
    case 'downloading':
      title = value === 100 ? 'Vérification du téléchargement…' : value === null ? 'Préparation du téléchargement…' : 'Téléchargement en cours…';
      message = version + ' · Tu peux continuer à utiliser PiP Browser.';
      break;
    case 'downloaded':
      title = version + ' prête à installer';
      message = 'PiP Browser va redémarrer. Ta session et tes réglages seront enregistrés.';
      action = 'Redémarrer et installer';
      primaryCommand = 'install';
      break;
    case 'installing':
      title = 'Lancement de l’installation…';
      message = 'PiP Browser va se fermer puis redémarrer.';
      break;
    case 'error':
      [title, message] = errorCopy[state.phase] || errorCopy.check;
      action = 'Réessayer';
      primaryCommand = 'check';
      break;
    default:
      title = state.status === 'up-to-date' ? 'PiP Browser est à jour' : 'Rechercher une mise à jour';
      message = 'Les nouvelles versions sont téléchargées en arrière-plan.';
      action = 'Rechercher';
      primaryCommand = 'check';
  }

  if (status.textContent !== title) status.textContent = title;
  if (detail.textContent !== message) detail.textContent = message;
  primary.hidden = !primaryCommand;
  if (action) primary.textContent = action;
  dismiss.textContent = state.status === 'downloaded' ? 'Plus tard'
    : busy && state.status !== 'installing' ? 'Continuer en arrière-plan' : 'Fermer';
}

primary.addEventListener('click', () => { if (primaryCommand) api.command(primaryCommand); });
dismiss.addEventListener('click', () => api.command('close'));
document.addEventListener('keydown', event => { if (event.key === 'Escape') api.command('close'); });
api.onState(render);
api.command('ready');
