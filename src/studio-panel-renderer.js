const $ = id => document.getElementById(id);
const api = window.studioPanel;
const controls = $('controls');
const heading = $('panel-title');
let current;
let renderState;
let measureFrame;

function scheduleMeasurement() {
  cancelAnimationFrame(measureFrame);
  measureFrame = requestAnimationFrame(() => {
    const panel = document.querySelector('.panel');
    const styles = getComputedStyle(panel);
    const verticalFrame = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom)
      + parseFloat(styles.borderTopWidth) + parseFloat(styles.borderBottomWidth);
    const status = $('message');
    api.command('measure', {
      kind: current,
      height: verticalFrame + panel.querySelector('header').offsetHeight + controls.scrollHeight + (status.hidden ? 0 : status.offsetHeight + 8),
    }).catch(() => {});
  });
}

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label) node.textContent = label;
  return node;
}

async function command(name, value) {
  const message = $('message');
  try {
    const result = await api.command(name, value);
    message.textContent = result?.error || (name === 'diagnostics-copy' ? 'Rapport copié.' : '');
  } catch { message.textContent = 'La commande a échoué.'; }
  message.hidden = !message.textContent;
  scheduleMeasurement();
}
$('dismiss').addEventListener('click', () => command('dismiss'));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); command('dismiss'); }
  if (event.key !== 'Tab') return;
  const items = [...document.querySelectorAll('button:enabled, input:enabled')]
    .filter(item => item.tabIndex >= 0 && item.getClientRects().length);
  const end = event.shiftKey ? items[0] : items.at(-1);
  if (end === document.activeElement || (event.shiftKey && document.activeElement === heading)) {
    event.preventDefault();
    (event.shiftKey ? items.at(-1) : items[0]).focus();
  }
});

function action(label, icon, name, value, shortcut) {
  const button = element('button', 'action');
  button.type = 'button';
  button.dataset.action = name;
  if (name === 'open') button.dataset.panel = value;
  const caption = element('span', '', label);
  button.append(studio.icon(icon), caption);
  if (shortcut) button.append(element('kbd', '', shortcut));
  button.addEventListener('click', () => command(name, value));
  return button;
}
function toggle(button, attribute = 'aria-pressed') {
  const mark = studio.icon('check');
  mark.classList.add('mark');
  button.append(mark);
  if (attribute === 'aria-checked') button.setAttribute('role', 'radio');
  return active => button.setAttribute(attribute, String(Boolean(active)));
}
function addAction(...args) {
  const button = action(...args);
  controls.append(button);
  return button;
}

const panels = {
  menu: ['Menu principal', state => {
    addAction('Nouvelle fenêtre', 'new', 'new', null, state.shortcuts.new);
    addAction('Favoris', 'library', 'open', 'bookmarks');
    const pin = toggle(addAction('Maintenir au premier plan', 'pin', 'pin'));
    addAction('Masquer les fenêtres', 'hide', 'visibility', null, state.shortcuts.visibility);
    addAction('Récupérer les fenêtres', 'reset', 'recover', null, state.shortcuts.recover);
    controls.append(element('hr'));
    addAction('Apparence Studio', 'settings', 'open', 'appearance');
    addAction('Diagnostic vidéo', 'diag', 'open', 'diagnostics');
    const updates = addAction('Mises à jour', 'reload', 'updates');
    return next => {
      pin(next.pinned);
      const status = next.updates || {};
      updates.querySelector('span').textContent = status.status === 'downloaded' ? 'Version ' + status.version + ' prête' :
        status.status === 'downloading' ? 'Téléchargement en cours…' :
        status.status === 'checking' ? 'Recherche en cours…' : 'Vérifier les mises à jour';
    };
  }],
  options: ['Options Studio', state => {
    addAction('Largeur de 640 px', 'reset', 'reset-size');
    addAction('Récupérer les fenêtres', 'reset', 'recover', null, state.shortcuts.recover);
    addAction('Apparence Studio', 'settings', 'open', 'appearance');
  }],
  modes: ['Modes', state => {
    const video = addAction('Vidéo', 'video', 'video');
    const markVideo = toggle(video);
    const markCompact = toggle(addAction('Compact', 'compact', 'compact', null, state.shortcuts.compact));
    const markGame = toggle(addAction('Jeu', 'game', 'game', null, state.shortcuts.game));
    const markSync = toggle(addAction('Synchro', 'sync', 'sync'));
    const hint = element('p', 'hint');
    controls.append(hint);
    return next => {
      markVideo(next.videoOnly && next.videoSupported);
      markCompact(next.compact);
      markGame(next.gameMode);
      markSync(next.sync.active && next.sync.inRoom);
      video.disabled = !next.videoSupported;
      hint.hidden = next.videoSupported;
      hint.textContent = 'Le mode Vidéo est disponible sur YouTube, Twitch et TikTok.';
    };
  }],
  opacity: ['Opacité', () => {
    const row = element('div', 'range-row');
    const input = element('input', 'range');
    Object.assign(input, { type: 'range', min: 20, max: 100 });
    input.setAttribute('aria-label', 'Opacité de cette fenêtre');
    const output = element('output');
    row.append(studio.icon('opacity'), input, output);
    controls.append(row);
    addAction('Revenir à 100 %', 'reset', 'opacity', 1);
    input.addEventListener('input', () => {
      const value = input.valueAsNumber;
      studio.showOpacity(input, output, value);
      command('opacity', value / 100);
    });
    return state => studio.showOpacity(input, output, Math.round(state.opacity * 100));
  }],
  dimensions: ['Dimensions et proportions', () => {
    const measures = element('dl', 'sizes');
    const values = ['Fenêtre', 'Zone de lecture', 'Ratio automatique'].map(label => {
      const value = element('dd', 'technical');
      measures.append(element('dt', '', label), value);
      return value;
    });
    const buttons = element('div', 'size-actions');
    const smaller = action('', 'minus', 'smaller');
    const larger = action('', 'plus', 'larger');
    smaller.setAttribute('aria-label', 'Diminuer la taille');
    smaller.title = 'Diminuer la taille';
    larger.setAttribute('aria-label', 'Augmenter la taille');
    larger.title = 'Augmenter la taille';
    buttons.append(smaller, action('640 px', 'reset', 'reset-size'), larger);
    controls.append(measures, buttons);
    return state => {
      [[state.window.width, state.window.height], [state.content.width, state.content.height]].forEach(([width, height], i) => {
        values[i].textContent = width + ' × ' + height + ' px';
      });
      values[2].textContent = studio.ratioLabel(state.aspectRatio);
    };
  }],
  appearance: ['Apparence Studio', state => {
    controls.append(element('p', 'hint', 'Couleur d’accent'));
    const grid = element('div', 'accent-grid');
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', 'Couleur d’accent');
    const picks = state.accents.map(accent => {
      const button = action(accent.label, 'check', 'accent', accent.id);
      button.dataset.accent = accent.id;
      const swatch = element('span', 'swatch');
      swatch.style.backgroundColor = accent.color;
      button.firstChild.replaceWith(swatch);
      const mark = toggle(button, 'aria-checked');
      grid.append(button);
      return { button, mark, id: accent.id };
    });
    grid.addEventListener('keydown', event => {
      const direction = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : 0;
      const index = picks.findIndex(pick => pick.button === event.target);
      if (!direction || index < 0) return;
      event.preventDefault();
      const next = picks[(index + direction + picks.length) % picks.length].button;
      next.focus();
      next.click();
    });
    controls.append(grid);
    addAction('Restaurer l’accent par défaut', 'reset', 'accent', state.defaultAccentId);
    return next => picks.forEach(({ button, mark, id }) => {
      const active = id === next.accent.id;
      mark(active);
      button.tabIndex = active ? 0 : -1;
    });
  }],
  diagnostics: ['Diagnostic vidéo', () => {
    const enabled = toggle(addAction('Activer le diagnostic', 'diag', 'diagnostics-toggle'));
    const copy = addAction('Copier le rapport', 'external', 'diagnostics-copy');
    const clear = addAction('Effacer le rapport', 'trash', 'diagnostics-clear');
    return state => {
      enabled(state.diagnostics.enabled);
      copy.disabled = !state.diagnostics.enabled && !state.diagnostics.hasData;
      clear.disabled = !state.diagnostics.hasData;
    };
  }],
  bookmarks: ['Favoris', () => {
    const list = element('ul', 'bookmark-list');
    const empty = element('p', 'hint', 'Ajoute une page à tes favoris avec l’étoile dans la barre d’adresse.');
    controls.append(list, empty);
    let previous;
    return state => {
      const contents = JSON.stringify(state.bookmarks);
      if (contents === previous) return;
      previous = contents;
      const restoreFocus = list.contains(document.activeElement);
      list.replaceChildren();
      empty.hidden = state.bookmarks.length > 0;
      for (const { title, url, favicon } of state.bookmarks) {
        const row = element('li');
        const open = action('', 'globe', 'bookmark-open', url);
        const details = element('span', 'bookmark-details');
        details.append(element('strong', '', title), element('small', '', url));
        open.lastChild.replaceWith(details);
        open.title = url;
        if (favicon) {
          const img = element('img');
          img.src = favicon;
          img.alt = '';
          open.firstChild.replaceWith(img);
        }
        const extra = [
          ['external', 'Ouvrir dans une nouvelle fenêtre', 'bookmark-new'],
          ['trash', 'Supprimer le favori', 'bookmark-remove'],
        ].map(([icon, label, name]) => {
          const button = action('', icon, name, url);
          button.className = 'icon-button' + (name === 'bookmark-remove' ? ' danger' : '');
          button.lastChild.remove();
          button.title = label;
          button.setAttribute('aria-label', label + ' · ' + title);
          return button;
        });
        row.append(open, ...extra);
        list.append(row);
      }
      if (restoreFocus) (list.querySelector('button') || heading).focus();
      scheduleMeasurement();
    };
  }],
};

api.onState(state => {
  studio.applyAccent(state.accent);
  if (current !== state.kind) {
    current = state.kind;
    controls.replaceChildren();
    $('message').hidden = true;
    const [title, build] = panels[current];
    heading.textContent = title;
    renderState = build(state);
    scheduleMeasurement();
  }
  renderState?.(state);
});
api.onFocus(() => {
  $('message').hidden = true;
  heading.focus();
});
document.fonts.ready.then(scheduleMeasurement);
