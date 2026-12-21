export interface FoundUpdate {
  readonly version: string;
  download(): Promise<void>;
  install(): Promise<void>;
}

export interface UpdateSource {
  /** Resolves to the newer release, or null when this build is current. Rejects on any failure. */
  check(): Promise<FoundUpdate | null>;
}
