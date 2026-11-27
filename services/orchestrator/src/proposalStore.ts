import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ProposalStep, TeamBlueprint } from '../../../packages/contracts/src/index.js';

export class LocalRecordStore<T extends { id: string }> {
  private readonly records = new Map<string, T>();

  constructor(private readonly filename?: string) {
    if (!filename) return;
    try {
      const saved = JSON.parse(readFileSync(filename, 'utf8')) as T[];
      for (const record of saved) this.records.set(record.id, record);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  get(id: string) {
    return this.records.get(id);
  }

  all() {
    return Array.from(this.records.values()).reverse();
  }

  recent() {
    return Array.from(this.records.values()).at(-1) ?? null;
  }

  save(record: T) {
    this.saveMany([record]);
    return record;
  }

  saveMany(records: T[]) {
    const next = new Map(this.records);
    for (const record of records) {
      next.delete(record.id);
      next.set(record.id, record);
    }
    if (this.filename) {
      const file = this.filename;
      const temporary = `${file}.${randomUUID()}.tmp`;
      mkdirSync(dirname(file), { recursive: true });
      try {
        writeFileSync(temporary, JSON.stringify(Array.from(next.values())), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        renameSync(temporary, file);
      } catch (error) {
        try { unlinkSync(temporary); } catch { /* The temporary file may not exist. */ }
        throw error;
      }
    }
    for (const record of records) {
      this.records.delete(record.id);
      this.records.set(record.id, record);
    }
  }
}

export class ProposalStore extends LocalRecordStore<TeamBlueprint> {}

export function replaceProposalStep(proposal: TeamBlueprint, index: number, step: ProposalStep): TeamBlueprint {
  const steps = proposal.steps.slice();
  steps[index] = step;
  return { ...proposal, steps };
}
