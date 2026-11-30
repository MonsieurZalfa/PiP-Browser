const $ = id => document.getElementById(id);
const address = $('address');
const addressForm = $('address-form');
const opacity = $('opacity');
let activeLauncher;

async function command(name, value) {
  try {
    const result = await window.pip.command(name, value);
    if (name === 'navigate') {
      address.setCustomValidity(result?.error || '');
      address.reportValidity();
    } else if (result?.error) {
      $('status').textContent = result.error;
    }
  } catch {
    $('status').textContent = 'La commande a échoué. Réessaie depuis le menu près de l’horloge.';
  }
}

addressForm.addEventListener('submit', event => { event.preventDefault(); command('navigate', address.value); });
address.addEventListener('input', () => address.setCustomValidity(''));
function selectAddress() {
  address.focus();
  address.select();
}
let enteringAddress = false;
addressForm.addEventListener('pointerdown', event => {
  enteringAddress = event.isPrimary && event.button === 0 && document.activeElement !== address;
});
addressForm.addEventListener('click', event => {
  if (event.button === 0 && (enteringAddress || event.target !== address)) selectAddress();
  enteringAddress = false;
});
window.pip.onFocusAddress(selectAddress);

document.addEventListener('click', event => {
  const control = event.target.closest('button');
  if (!control || control.disabled) return;
  if (control.dataset.panel) {
    const { right } = control.getBoundingClientRect();
    command('open-panel', { kind: control.dataset.panel, right, launcher: control.id });
  } else if (control.dataset.command) command(control.dataset.command);
});
document.addEventListener('pointerdown', event => {
  if (activeLauncher && !event.target.closest('[data-panel]')) command('dismiss-panel');
});
window.pip.onPanelVisibility(({ launcher, open, restoreFocus }) => {
  const button = $(launcher);
  if (!button) return;
  if (open) activeLauncher = launcher;
  else if (activeLauncher === launcher) activeLauncher = null;
  button.setAttribute('aria-expanded', String(Boolean(open)));
  if (restoreFocus) button.focus();
});

function bindGesture(target, kind) {
  let pointer;
  const point = event => ({ x: event.screenX, y: event.screenY });
  target.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    target.setPointerCapture(pointer);
    command(kind + '-start', { ...point(event), edge: target.dataset.edge });
  });
  target.addEventListener('pointermove', event => {
    if (event.pointerId === pointer) command(kind + '-move', point(event));
  });
  function stop(event) {
    if (event.pointerId !== pointer) return;
    pointer = undefined;
    command(kind + '-end');
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) target.addEventListener(event, stop);
}
for (const target of document.querySelectorAll('[data-edge]')) bindGesture(target, 'resize');
bindGesture(document.querySelector('.drag-zone'), 'move');

function changeOpacity() {
  const value = opacity.valueAsNumber;
  studio.showOpacity(opacity, $('opacity-value'), value);
  command('opacity', value / 100);
}
opacity.addEventListener('input', changeOpacity);

let displayedUrl;
function showAddress(url) {
  if (document.activeElement !== address) address.value = url;
  if (url === displayedUrl) return;
  displayedUrl = url;
  const preview = $('address-preview');
  preview.replaceChildren();
  addressForm.classList.remove('has-preview');
  try {
    const page = new URL(url);
    if (page.protocol === 'http:') {
      const protocol = document.createElement('span');
      protocol.className = 'http';
      protocol.textContent = 'http://';
      preview.append(protocol);
    }
    preview.append(page.host);
    const path = document.createElement('span');
    path.className = 'path';
    path.textContent = page.pathname === '/' && !page.search && !page.hash ? '' : page.pathname + page.search + page.hash;
    preview.append(path);
    addressForm.classList.add('has-preview');
    preview.title = url;
    address.title = url;
  } catch { address.removeAttribute('title'); }
}
address.addEventListener('blur', () => {
  address.value = displayedUrl || '';
  address.setCustomValidity('');
});

function press(id, active, title) {
  const control = $(id);
  control.setAttribute('aria-pressed', String(Boolean(active)));
  if (title) control.title = title;
}

let aspectRatio;
function showDimensions() {
  const ratio = studio.ratioLabel(aspectRatio);
  document.querySelector('.dimensions .width').textContent = innerWidth;
  document.querySelector('.dimensions .ratio').textContent = ratio;
  $('dimensions').setAttribute('aria-label', 'Dimensions de la fenêtre, ' + innerWidth + ' pixels de large, ratio ' + ratio);
}
addEventListener('resize', showDimensions);
showDimensions();

window.pip.onState(state => {
  const activeVideo = state.videoOnly && state.videoSupported;
  document.documentElement.classList.toggle('compact', state.compact);
  document.documentElement.classList.toggle('minimal-frame', state.compact || activeVideo);
  studio.applyAccent(state.accent);
  showAddress(state.url);
  const icon = $('favicon');
  if (state.favicon) {
    if (icon.getAttribute('src') !== state.favicon) icon.src = state.favicon;
    icon.hidden = false;
  } else {
    icon.removeAttribute('src');
    icon.hidden = true;
  }
  studio.showOpacity(opacity, $('opacity-value'), Math.round(state.opacity * 100));
  $('opacity-panel').title = 'Opacité · ' + $('opacity-value').textContent;
  $('back').disabled = !state.canGoBack;
  $('reload').setAttribute('aria-busy', String(state.loading));
  $('reload').title = state.loading ? 'Chargement en cours' : 'Actualiser';
  press('bookmark', state.bookmarked, state.bookmarked ? 'Retirer des favoris' : 'Ajouter aux favoris');
  $('bookmark').setAttribute('aria-label', $('bookmark').title);
  $('bookmark').disabled = !state.canBookmark;
  press('pin', state.pinned, state.pinned ? 'Désactiver le maintien au premier plan' : 'Maintenir au premier plan');
  $('video').disabled = !state.videoSupported;
  const synced = state.sync?.active && state.sync?.inRoom;
  press('video', activeVideo);
  press('sync', synced, state.sync?.active ? 'Fenêtre choisie pour la synchro · ouvrir le panneau Synchro' : 'Ouvrir la synchronisation de guilde');
  press('game', state.gameMode);
  press('compact', state.compact);
  const activeMode = state.gameMode ? 'game' : state.compact ? 'compact' : synced ? 'sync' : activeVideo ? 'video' : null;
  const picker = $('modes');
  picker.dataset.active = String(Boolean(activeMode));
  picker.querySelector('use').setAttribute('href', 'studio-icons.svg#' + (activeMode || 'video'));
  picker.querySelector('span').textContent = activeMode ? $(activeMode).getAttribute('aria-label') : 'Modes';
  picker.setAttribute('aria-label', 'Choisir un mode · ' + picker.querySelector('span').textContent);
  aspectRatio = state.aspectRatio;
  showDimensions();
  for (const [name, description] of Object.entries({ new: 'Nouvelle fenêtre', game: 'Laisser les clics traverser', compact: 'Masquer les commandes' })) {
    $(name).title = description + ' · ' + (state.shortcuts[name] || 'menu PiP près de l’horloge');
  }
  const updateReady = state.updates?.status === 'downloaded';
  $('menu').classList.toggle('update-ready', updateReady);
  $('menu').title = updateReady ? 'Menu principal · mise à jour prête à installer' : 'Menu principal';
  $('menu').setAttribute('aria-label', $('menu').title);
  document.title = state.title ? state.title + ' - PiP Browser' : 'PiP Browser';
});
$('favicon').addEventListener('error', () => { $('favicon').hidden = true; });
command('ready');
