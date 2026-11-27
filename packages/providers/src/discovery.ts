import { execFile } from 'node:child_process';
import type { ProviderName } from '../../contracts/src/index.js';

export interface ProviderHealth {
  provider: ProviderName;
  status: 'available' | 'unavailable' | 'timeout';
  version?: string;
  reasonCode: string;
}

type Probe = (command: string, timeoutMs: number) => Promise<{ stdout: string }>;

const nativeProbe: Probe = (command, timeoutMs) => new Promise((resolve, reject) => {
  execFile(command, ['--version'], { shell: false, timeout: timeoutMs, windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
    if (error) reject(error);
    else resolve({ stdout });
  });
});

export async function discoverProvider(provider: ProviderName, probe: Probe = nativeProbe, timeoutMs = 2000): Promise<ProviderHealth> {
  try {
    const result = await probe(provider, timeoutMs);
    const version = result.stdout.trim().split(/\r?\n/)[0]?.slice(0, 120);
    if (!version) return { provider, status: 'unavailable', reasonCode: 'EMPTY_VERSION' };
    return { provider, status: 'available', version, reasonCode: 'CLI_VERSION_OK' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const timeout = message.includes('PROBE_TIMEOUT') || message.includes('ETIMEDOUT') || (error as { killed?: boolean })?.killed === true;
    return { provider, status: timeout ? 'timeout' : 'unavailable', reasonCode: timeout ? 'PROBE_TIMEOUT' : 'CLI_UNAVAILABLE' };
  }
}

export async function discoverLocalProviders(): Promise<ProviderHealth[]> {
  return Promise.all([discoverProvider('codex'), discoverProvider('claude')]);
}
