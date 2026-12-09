/**
 * Lazy browser loader for RDKit.js (WASM). The runtime is fetched only when
 * first needed; failures are reported, never fatal (the editor works without it).
 */
import type { MainModule as RDKitModule } from '@rdkit/rdkit';
import { RDKIT_VERSION } from './rdkitVersion';

export type { RDKitModule };

/** Where RDKit_minimal.js / .wasm live: bundled copy, or a CDN for the single-file build. */
const BASE: string =
  import.meta.env.VITE_RDKIT_CDN === '1'
    ? `https://unpkg.com/@rdkit/rdkit@${RDKIT_VERSION}/dist/`
    : `${import.meta.env.BASE_URL}rdkit/`;

let promise: Promise<RDKitModule> | undefined;

export function loadRDKit(): Promise<RDKitModule> {
  promise ??= new Promise<RDKitModule>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${BASE}RDKit_minimal.js`;
    script.onload = () => {
      const init = (window as unknown as { initRDKitModule: (o: object) => Promise<RDKitModule> }).initRDKitModule;
      init({ locateFile: () => `${BASE}RDKit_minimal.wasm` }).then(resolve, reject);
    };
    script.onerror = () => reject(new Error(`RDKit을 불러오지 못했습니다 (${BASE})`));
    document.head.append(script);
  });
  return promise;
}

/** RDKit canonical SMILES, or undefined if RDKit rejects the input. */
export function canonicalSmiles(rdkit: RDKitModule, smiles: string): string | undefined {
  const mol = rdkit.get_mol(smiles);
  if (!mol) return undefined;
  try {
    return mol.is_valid() ? mol.get_smiles() : undefined;
  } finally {
    mol.delete();
  }
}
