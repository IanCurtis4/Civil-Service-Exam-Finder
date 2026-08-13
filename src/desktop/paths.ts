import { join } from 'node:path';

import type { AppConfig } from '../config.js';

export const DESKTOP_PRODUCT_NAME = 'CivilServiceExamFinder';

/**
 * Windows executables keep mutable state outside their install directory. The
 * fallback is used only on systems that do not expose LOCALAPPDATA.
 */
export function desktopUserDataDirectory(
  localAppData: string | undefined,
  fallbackUserDataDirectory: string,
): string {
  const configuredLocalAppData = localAppData?.trim();
  return configuredLocalAppData === undefined || configuredLocalAppData === ''
    ? fallbackUserDataDirectory
    : join(configuredLocalAppData, DESKTOP_PRODUCT_NAME);
}

export function createDesktopConfig(
  userDataDirectory: string,
): Pick<AppConfig, 'dataDir' | 'databasePath'> {
  return {
    dataDir: userDataDirectory,
    databasePath: join(userDataDirectory, 'exam-finder.sqlite'),
  };
}
