import { describe, expect, it, vi } from 'vitest';

import { createDesktopConfig, desktopUserDataDirectory } from '../src/desktop/paths.js';
import {
  createDesktopWindowOptions,
  isDesktopExternalUrlAllowed,
  isDesktopNavigationAllowed,
  startDesktopRuntime,
  type DesktopApp,
  type DesktopQuitEvent,
  type DesktopWindow,
} from '../src/desktop/runtime.js';

describe('desktop runtime', () => {
  it('uses LOCALAPPDATA for mutable application data and creates a fixed SQLite path', () => {
    const userDataDirectory = desktopUserDataDirectory(
      'C:\\Users\\Ana\\AppData\\Local',
      'fallback',
    );

    expect(userDataDirectory).toBe('C:\\Users\\Ana\\AppData\\Local\\CivilServiceExamFinder');
    expect(createDesktopConfig(userDataDirectory)).toEqual({
      dataDir: userDataDirectory,
      databasePath: 'C:\\Users\\Ana\\AppData\\Local\\CivilServiceExamFinder\\exam-finder.sqlite',
    });
  });

  it('uses an isolated loopback server, one instance and a clean, once-only shutdown', async () => {
    const events = new Map<string, (() => void) | ((event: DesktopQuitEvent) => void)>();
    const app = fakeApp(events);
    const window = fakeWindow();
    const close = vi.fn(async () => undefined);
    const openExternal = vi.fn(async () => undefined);
    const startServer = vi.fn(async () => ({ url: 'http://127.0.0.1:54444', close }));
    const createWindow = vi.fn(() => window);

    const runtime = await startDesktopRuntime({
      app,
      localAppData: 'C:\\Users\\Ana\\AppData\\Local',
      createWindow,
      openExternal,
      startServer,
    });

    expect(runtime).toMatchObject({
      started: true,
      userDataDirectory: 'C:\\Users\\Ana\\AppData\\Local\\CivilServiceExamFinder',
    });
    expect(startServer).toHaveBeenCalledWith(
      {
        dataDir: 'C:\\Users\\Ana\\AppData\\Local\\CivilServiceExamFinder',
        databasePath: 'C:\\Users\\Ana\\AppData\\Local\\CivilServiceExamFinder\\exam-finder.sqlite',
      },
      0,
    );
    expect(createWindow).toHaveBeenCalledWith(createDesktopWindowOptions());
    expect(window.loadURL).toHaveBeenCalledWith('http://127.0.0.1:54444');
    expect(window.webContents.setWindowOpenHandler).toHaveBeenCalled();

    const openHandler = window.windowOpenHandler!;
    expect(openHandler({ url: 'https://entidade.example/edital.pdf' })).toEqual({ action: 'deny' });
    expect(openHandler({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' });
    await Promise.resolve();
    expect(openExternal).toHaveBeenCalledOnce();
    expect(openExternal).toHaveBeenCalledWith('https://entidade.example/edital.pdf');

    events.get('second-instance')!();
    expect(window.restore).toHaveBeenCalled();
    expect(window.show).toHaveBeenCalled();
    expect(window.focus).toHaveBeenCalled();

    const preventDefault = vi.fn();
    (events.get('before-quit')! as (event: DesktopQuitEvent) => void)({ preventDefault });
    await runtime.shutdown();
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(app.quit).toHaveBeenCalledOnce();
  });

  it('does not start a second process when the instance lock is unavailable', async () => {
    const app = fakeApp(new Map(), false);
    const startServer = vi.fn();

    await expect(
      startDesktopRuntime({
        app,
        createWindow: fakeWindow,
        openExternal: async () => undefined,
        startServer,
      }),
    ).resolves.toMatchObject({ started: false });
    expect(startServer).not.toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalledOnce();
  });

  it('denies external navigation and keeps Node out of the renderer', () => {
    expect(
      isDesktopNavigationAllowed('http://127.0.0.1:4567', 'http://127.0.0.1:4567/api/notices'),
    ).toBe(true);
    expect(isDesktopNavigationAllowed('http://127.0.0.1:4567', 'https://external.example/')).toBe(
      false,
    );
    expect(isDesktopExternalUrlAllowed('https://external.example/edital.pdf')).toBe(true);
    expect(isDesktopExternalUrlAllowed('http://external.example/edital.pdf')).toBe(true);
    expect(isDesktopExternalUrlAllowed('javascript:alert(1)')).toBe(false);
    expect(isDesktopExternalUrlAllowed('file:///C:/Windows/System32/calc.exe')).toBe(false);
    expect(createDesktopWindowOptions().webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    });
  });
});

function fakeApp(
  events: Map<string, (() => void) | ((event: DesktopQuitEvent) => void)>,
  lock = true,
): DesktopApp & { quit: ReturnType<typeof vi.fn> } {
  return {
    setName: vi.fn(),
    getPath: vi.fn(() => 'C:\\fallback'),
    setPath: vi.fn(),
    requestSingleInstanceLock: vi.fn(() => lock),
    whenReady: vi.fn(async () => undefined),
    quit: vi.fn(),
    on: vi.fn((event, listener) => events.set(event, listener)),
  };
}

type WindowOpenHandler = Parameters<DesktopWindow['webContents']['setWindowOpenHandler']>[0];
type FakeWindow = DesktopWindow & { windowOpenHandler?: WindowOpenHandler };

function fakeWindow(): FakeWindow {
  const window: FakeWindow = {
    isMinimized: vi.fn(() => true),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    loadURL: vi.fn(async () => undefined),
    webContents: {
      setWindowOpenHandler: vi.fn((handler) => {
        window.windowOpenHandler = handler;
      }),
      on: vi.fn(),
    },
  };
  return window;
}
