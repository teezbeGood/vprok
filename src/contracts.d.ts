// Shared contracts for classic MV3 scripts. The page receives only serialized data.
type Mode = -1 | 0 | 120 | 300;
interface BufferSettings { target: Mode; limitMiB: number; hybrid?:boolean }
interface DiskRequest { op:'put'|'get'|'drop'|'clear'; id:number; seq:number; data?:ArrayBuffer }
interface DiskReply { seq:number; ok:boolean; data?:ArrayBuffer }
interface BufferReport {
  actual: number; state?: string; engine?: string; extra?: number; ahead?: number; behind?:number; reclaimable?:number;
  held?: boolean; bytes?: number; rate?: number; density?: number; budget?: number;
  hits?: number; bufferOnly?: boolean; restriction?: string; reason?: string;
  diskBytes?:number; diskFailed?:boolean;
  instance?: string; documentId?: string; remaining?: number;
}
interface PageIntegration {
  origin: string;
  show(tabId: number): Promise<string | null>;
  setup(): void;
  translate(): void;
  resetKey(key: string): boolean;
}
interface Panel { id: string; button: string; title: string }
declare var vprokPanel: Panel | undefined;
declare var vprokIntegration: PageIntegration | undefined;
declare var vprokLocale: Record<string, string[]> | undefined;
declare var vprokEmbedOrigin: string | undefined;
declare var vprokEmbedPending: boolean;
declare var vprokAccess: { init(): Promise<void>; display(connected: boolean): void } | undefined;
declare var vprokSession: {
  current(): boolean; version: string; signal: AbortSignal; stop(): void;
  enter(name: string): boolean;
} | undefined;
declare var vprokMonitor: boolean;
declare function importScripts(...scripts: string[]): void;
interface Vote {score: number; limit: number; used: number; reclaimable?:number; playing: boolean; foreground: boolean; idle: boolean; hybrid?:boolean}
interface Candidate { score: number; weight: number; limit: number; used: number; enabled?: boolean; budget?: number; previous?: number; sent?: boolean; release?:()=>void }
interface Navigator { connection?: {saveData?:boolean} }
interface DocumentEventMap {
  'vprok:disk': CustomEvent<DiskRequest>;
  'vprok:disk-result': CustomEvent<DiskReply>;
  'vprok:result': CustomEvent<string>;
  'vprok:apply': CustomEvent<string>;
}
