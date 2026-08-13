import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { z } from 'zod';

const logLevelSchema = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']);

const fileConfigSchema = z
  .object({
    dataDir: z.string().trim().min(1).optional(),
    databasePath: z.string().trim().min(1).optional(),
    logLevel: logLevelSchema.optional(),
  })
  .strict();

export const appConfigSchema = z.object({
  dataDir: z.string().min(1),
  databasePath: z.string().min(1),
  logLevel: logLevelSchema,
});

export type AppConfig = z.infer<typeof appConfigSchema>;

export type ConfigLoadOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

function readLocalConfig(path: string): z.infer<typeof fileConfigSchema> {
  if (!existsSync(path)) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Não foi possível ler a configuração em ${path}: ${reason}`);
  }

  const result = fileConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`Configuração inválida em ${path}: ${z.prettifyError(result.error)}`);
  }

  return result.data;
}

export function loadConfig(options: ConfigLoadOptions = {}): AppConfig {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const configuredPath = env.EXAM_FINDER_CONFIG ?? 'config/local.json';
  const localConfig = readLocalConfig(resolve(cwd, configuredPath));

  const dataDir = env.EXAM_FINDER_DATA_DIR ?? localConfig.dataDir ?? 'data';
  const result = appConfigSchema.safeParse({
    dataDir,
    databasePath:
      env.EXAM_FINDER_DATABASE_PATH ??
      localConfig.databasePath ??
      join(dataDir, 'exam-finder.sqlite'),
    logLevel: env.EXAM_FINDER_LOG_LEVEL ?? localConfig.logLevel ?? 'info',
  });

  if (!result.success) {
    throw new Error(`Configuração inválida: ${z.prettifyError(result.error)}`);
  }

  return result.data;
}
