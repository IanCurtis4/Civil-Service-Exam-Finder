import type { SeedDefinition, SeedPreview, StoredSeed, StoredSeedVersion } from '../domain/seed.js';
import type { SeedRepository } from '../domain/repositories.js';
import { parseSeedDefinition } from '../infrastructure/seeds/seed-schema.js';
import type { SeedPreviewService } from '../infrastructure/seeds/seed-preview.js';
import { AccessPolicyError } from '../infrastructure/http/access-policy-client.js';

export class ManageSeedsService {
  constructor(
    private readonly seeds: SeedRepository,
    private readonly previewService: SeedPreviewService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  validate(value: unknown): SeedDefinition {
    return parseSeedDefinition(value);
  }

  add(value: unknown, origin: string): StoredSeed {
    const definition = this.validate(value);
    const now = this.now().toISOString();
    return this.seeds.save(definition, origin, 'active', now, null);
  }

  list(): StoredSeed[] {
    return this.seeds.list();
  }

  history(id: string): StoredSeedVersion[] {
    if (this.seeds.findById(id) === undefined) throw new Error(`Semente não encontrada: ${id}`);
    return this.seeds.listVersions(id);
  }

  restore(id: string, versionNumber: number): StoredSeed {
    return this.seeds.restoreVersion(id, versionNumber, this.now().toISOString());
  }

  /** Validates and previews an unsaved definition without changing the registry. */
  previewDefinition(value: unknown): Promise<SeedPreview> {
    return this.previewService.preview(this.validate(value));
  }

  pause(id: string): StoredSeed {
    return this.seeds.setState(id, 'paused', this.now().toISOString());
  }

  async testDryRun(id: string): Promise<SeedPreview> {
    const seed = this.seeds.findById(id);
    if (seed === undefined) throw new Error(`Semente não encontrada: ${id}`);
    if (seed.state !== 'active')
      throw new Error(`Semente ${id} está ${seed.state}; a prévia exige estado active.`);
    try {
      return await this.previewService.preview(seed.definition);
    } catch (error) {
      if (error instanceof AccessPolicyError && error.code === 'robots_disallowed') {
        this.seeds.setState(id, 'blocked_by_robots', this.now().toISOString());
      }
      throw error;
    }
  }
}
