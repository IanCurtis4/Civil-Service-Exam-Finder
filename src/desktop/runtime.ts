import type { AppConfig } from '../config.js';

import { createDesktopConfig, desktopUserDataDirectory } from './paths.js';

export type DesktopWindowOptions = {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  show: boolean;
  title: string;
  webPreferences: {
    contextIsolation: boolean;
    sandbox: boolean;
    nodeIntegration: boolean;
    webSecurity: boolean;
    allowRunningInsecureContent: boolean;
  };
};

export type DesktopQuitEvent = { preventDefault(): void };

export type DesktopWindow = {
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
  loadURL(url: string): Promise<void>;
  webContents: {
    setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
    on(
      event: 'will-navigate',
      listener: (event: { preventDefault(): void }, url: string) => void,
    ): void;
  };
};

export type DesktopApp = {
  setName(name: string): void;
  getPath(name: 'userData'): string;
  setPath(name: 'userData', value: string): void;
  requestSingleInstanceLock(): boolean;
  whenReady(): Promise<void>;
  quit(): void;
  on(
    event: 'second-instance' | 'before-quit',
    listener: (() => void) | ((event: DesktopQuitEvent) => void),
  ): void;
};

export type DesktopServer = {
  url: string;
  close(): Promise<void>;
};

export type DesktopRuntimeDependencies = {
  app: DesktopApp;
  localAppData?: string;
  openExternal(url: string): Promise<void>;
  createWindow(options: DesktopWindowOptions): DesktopWindow;
  startServer(
    config: Pick<AppConfig, 'dataDir' | 'databasePath'>,
    port: number,
  ): Promise<DesktopServer>;
};

export type DesktopRuntime = {
  started: boolean;
  userDataDirectory: string;
  shutdown(): Promise<void>;
};

export function createDesktopWindowOptions(): DesktopWindowOptions {
  return {
    width: 1280,
    height: 860,
    minWidth: 860,
    minHeight: 600,
    show: true,
    title: 'Civil Service Exam Finder',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  };
}

export function isDesktopNavigationAllowed(applicationUrl: string, targetUrl: string): boolean {
  try {
    return new URL(applicationUrl).origin === new URL(targetUrl).origin;
  } catch {
    return false;
  }
}

export function isDesktopExternalUrlAllowed(targetUrl: string): boolean {
  try {
    const url = new URL(targetUrl);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

export async function startDesktopRuntime(
  dependencies: DesktopRuntimeDependencies,
): Promise<DesktopRuntime> {
  const { app } = dependencies;
  app.setName('Civil Service Exam Finder');
  const userDataDirectory = desktopUserDataDirectory(
    dependencies.localAppData,
    app.getPath('userData'),
  );
  app.setPath('userData', userDataDirectory);

  let server: DesktopServer | undefined;
  let mainWindow: DesktopWindow | undefined;
  let shutdownPromise: Promise<void> | undefined;
  const shutdown = async (): Promise<void> => {
    if (shutdownPromise !== undefined) return shutdownPromise;
    shutdownPromise = (async () => {
      await server?.close();
      app.quit();
    })();
    return shutdownPromise;
  };

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return { started: false, userDataDirectory, shutdown };
  }

  app.on('second-instance', () => {
    if (mainWindow === undefined) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.on('before-quit', (event) => {
    if (shutdownPromise !== undefined) return;
    event.preventDefault();
    void shutdown();
  });

  try {
    await app.whenReady();
    const localServer = await dependencies.startServer(createDesktopConfig(userDataDirectory), 0);
    server = localServer;
    mainWindow = dependencies.createWindow(createDesktopWindowOptions());
    mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
      if (isDesktopExternalUrlAllowed(targetUrl)) {
        void dependencies.openExternal(targetUrl).catch(() => undefined);
      }
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isDesktopNavigationAllowed(localServer.url, targetUrl)) event.preventDefault();
    });
    await mainWindow.loadURL(localServer.url);
    return { started: true, userDataDirectory, shutdown };
  } catch (error) {
    await shutdown();
    throw error;
  }
}
