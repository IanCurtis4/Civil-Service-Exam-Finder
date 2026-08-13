import { app, BrowserWindow, shell } from 'electron';

import { startLocalWebServer } from '../web-server.js';
import { startDesktopRuntime, type DesktopApp, type DesktopQuitEvent } from './runtime.js';

const desktopApp: DesktopApp = {
  setName: (name) => app.setName(name),
  getPath: (name) => app.getPath(name),
  setPath: (name, value) => app.setPath(name, value),
  requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
  whenReady: () => app.whenReady(),
  quit: () => app.quit(),
  on: (event, listener) => {
    if (event === 'second-instance') {
      app.on('second-instance', listener as () => void);
      return;
    }
    app.on('before-quit', listener as (event: DesktopQuitEvent) => void);
  },
};

const smokeMode = process.argv.includes('--desktop-smoke');

void startDesktopRuntime({
  app: desktopApp,
  ...(process.env.LOCALAPPDATA === undefined ? {} : { localAppData: process.env.LOCALAPPDATA }),
  createWindow: (options) =>
    new BrowserWindow({ ...options, ...(smokeMode ? { show: false } : {}) }),
  openExternal: async (url) => shell.openExternal(url),
  startServer: startLocalWebServer,
})
  .then(async (runtime) => {
    if (smokeMode && runtime.started) await runtime.shutdown();
  })
  .catch((error: unknown) => {
    process.stderr.write(`Não foi possível iniciar o aplicativo desktop: ${String(error)}\n`);
    app.quit();
  });
