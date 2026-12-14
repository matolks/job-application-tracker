// Types for catalog.js, so the desktop app's TypeScript can import it.
export declare const REMOTE: string;
export declare const US_STATES: Record<string, string>;
export declare const LOCATIONS: string[];
export declare const JOB_TITLES: string[];
export declare function normalizeLocation(input: unknown): { location: string; custom: boolean };
export declare function isKnownLocation(value: unknown): boolean;
export declare const SOURCES: string[];
export declare function normalizeSource(input: unknown): string;
export declare const RELATIONSHIPS: string[];
export declare function normalizeRelationship(input: unknown): string;
export declare function normalizeLinkedIn(raw: unknown): string;
export declare const NOT_INTERESTED: "Not interested";
export declare function restoredStatus<T extends { previousStatus?: string }>(app: T): string;
export declare function withDateChanges<
  T extends {
    status: string;
    dateApplied: string;
    statusDate?: string;
    previousStatus?: string;
    notInterestedReason?: string;
  },
>(before: T | undefined | null, after: T, today: string, options?: { dateAppliedSet?: boolean }): T;
