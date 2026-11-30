function createUpdateManager({ app, autoUpdater, onChange = () => {}, beforeInstall = () => {}, enabled = true }) {
  const installedVersion = app.getVersion();
  let state = { enabled, installedVersion, status: enabled ? 'idle' : 'disabled', version: null, progress: null };
  let checking = null, startupTimer, periodicTimer;
  const setState = patch => { state = { ...state, ...patch }; onChange(state); };
  const active = () => ['checking', 'downloading', 'downloaded', 'installing'].includes(state.status);
  const fail = error => {
    if (state.status === 'error') return;
    const phase = state.status === 'installing' ? 'install' : state.status === 'downloading' ? 'download' : 'check';
    console.warn('Mise à jour :', error.message);
    setState({ status: 'error', phase });
  };

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('update-available', info => {
    if (enabled && state.status === 'checking') setState({ status: 'downloading', version: info.version });
  });
  autoUpdater.on('download-progress', info => {
    if (state.status !== 'downloading' || !Number.isFinite(info.percent)) return;
    const progress = Math.max(0, Math.min(100, Math.floor(info.percent)));
    if (progress !== state.progress) setState({ progress });
  });
  autoUpdater.on('update-not-available', () => {
    if (state.status === 'checking') setState({ status: 'up-to-date' });
  });
  autoUpdater.on('update-downloaded', info => {
    if (enabled && state.status === 'downloading') setState({ status: 'downloaded', version: info.version, progress: 100 });
  });
  autoUpdater.on('error', error => {
    if (['checking', 'downloading', 'installing'].includes(state.status)) fail(error);
  });

  function check() {
    if (checking) return checking;
    if (!enabled || active()) return;
    // The result of the check and the background download are separate promises.
    checking = Promise.resolve().then(async () => {
      const result = await autoUpdater.checkForUpdates();
      result?.downloadPromise?.catch(error => { if (state.status === 'downloading') fail(error); });
      if (state.status === 'checking') setState({ status: 'up-to-date' });
      return result;
    }).catch(error => {
      if (['checking', 'downloading'].includes(state.status)) fail(error);
    }).finally(() => { checking = null; });
    setState({ status: 'checking', version: null, progress: null, phase: null });
    return checking;
  }

  function install() {
    if (!enabled || state.status !== 'downloaded') return;
    setState({ status: 'installing' });
    try {
      beforeInstall();
      autoUpdater.quitAndInstall(false, true);
    } catch (error) { fail(error); }
  }

  function label() {
    if (state.status === 'checking') return 'Recherche de mises à jour…';
    if (state.status === 'downloading') return 'Afficher le téléchargement…';
    if (state.status === 'downloaded') return 'Version ' + state.version + ' prête…';
    return 'Mises à jour…';
  }

  return {
    get state() { return state; }, label, check, install,
    start() {
      if (!enabled || startupTimer || periodicTimer) return;
      startupTimer = setTimeout(check, 10000);
      periodicTimer = setInterval(check, 6 * 60 * 60 * 1000);
      startupTimer.unref?.();
      periodicTimer.unref?.();
    },
    dispose() { clearTimeout(startupTimer); clearInterval(periodicTimer); },
  };
}
module.exports = { createUpdateManager };
