import { createTargetPreview, type TargetPreview } from '../domain/targeting.js';
import type { InterestProfileRepository, SeedRepository } from '../domain/repositories.js';
import type { SeedPreview } from '../domain/seed.js';

export type SeedDryRun = {
  testDryRun(id: string): Promise<SeedPreview>;
};

/**
 * Keeps discovery separate from targeting. The supplied dry-run only returns
 * lightweight candidates; this service never resolves a detail or downloads a
 * document.
 */
export class TargetPreviewService {
  constructor(
    private readonly profiles: InterestProfileRepository,
    private readonly seeds: SeedRepository,
    private readonly discovery: SeedDryRun,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async preview(profileName: string, seedId: string): Promise<TargetPreview> {
    const profile = this.profiles.findByName(profileName);
    if (profile === undefined) throw new Error(`Perfil nao encontrado: ${profileName}`);
    const seed = this.seeds.findById(seedId);
    if (seed === undefined) throw new Error(`Semente nao encontrada: ${seedId}`);
    const preview = await this.discovery.testDryRun(seedId);
    return createTargetPreview(
      profile,
      preview.candidates.map((candidate) => ({
        ...candidate,
        seedId: preview.seedId,
        seedName: seed.definition.name,
      })),
      this.now(),
    );
  }
}
