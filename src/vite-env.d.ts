/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** '1' → load RDKit from unpkg (single-file build). */
  readonly VITE_RDKIT_CDN?: string;
}
