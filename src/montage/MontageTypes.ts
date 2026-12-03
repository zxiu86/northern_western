export type MontageFileRole = 'html' | 'css' | 'js' | 'asset';

export interface MontageRelatedFile {
  relativePath: string;
  name: string;
  role: MontageFileRole;
  size: number;
  mtimeMs: number;
}

export interface MontageRawFileEntry {
  relativePath: string;
  size: number;
  mtimeMs: number;
  htmlTitle?: string;
}

export interface MontageDescriptor {
  id: string;
  name: string;
  entryPath: string;
  entryUrl: string;
  baseUrl: string;
  kind: 'folder' | 'single-file';
  hasCss: boolean;
  hasJs: boolean;
  files: MontageRelatedFile[];
  signature: string;
}

export interface MontageCatalogResponse {
  signature: string;
  montages: MontageDescriptor[];
}

export interface MontageFrameSync {
  active: boolean;
  playing: boolean;
  timeSeconds: number;
  durationSeconds: number;
  width: number;
  height: number;
}
