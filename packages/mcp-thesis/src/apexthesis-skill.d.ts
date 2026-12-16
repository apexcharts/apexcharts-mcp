declare module 'apexthesis-skill' {
  export const packageDir: string;
  export const skillFile: string;
  export const referencesDir: string;
  export const referenceFiles: string[];
  export function referencePath(filename: string): string;
  /** The custom elements manifest of the apex-thesis version the docs were generated from. */
  export const manifestFile: string;
  /** The apex-thesis version the docs were generated from. */
  export const libraryVersion: string;
}
