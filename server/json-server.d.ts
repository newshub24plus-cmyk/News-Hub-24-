declare module 'json-server/lib/adapters/normalized-adapter.js' {
  export const DEFAULT_SCHEMA_PATH: string;
  export class NormalizedAdapter<T = Record<string, unknown>> {
    constructor(adapter: unknown);
    read(): Promise<T | null>;
    write(data: T): Promise<void>;
  }
}

declare module 'json-server/lib/parse-where.js' {
  export function parseWhere(queryString: string): Record<string, unknown>;
}

declare module 'json-server/lib/service.js' {
  export function isItem(obj: unknown): obj is Record<string, unknown>;
  export class Service {
    constructor(db: unknown);
    has(name: string): boolean;
    findById(name: string, id: string, query?: Record<string, unknown>): unknown;
    find(
      name: string,
      opts: {
        where?: Record<string, unknown>;
        sort?: string;
        page?: number;
        perPage?: number;
        embed?: unknown;
      }
    ): unknown;
    create(name: string, data?: Record<string, unknown>): Promise<unknown>;
    update(name: string, body?: Record<string, unknown>): Promise<unknown>;
    patch(name: string, body?: Record<string, unknown>): Promise<unknown>;
    updateById(name: string, id: string, body?: Record<string, unknown>): Promise<unknown>;
    patchById(name: string, id: string, body?: Record<string, unknown>): Promise<unknown>;
    destroyById(name: string, id: string, dependent?: unknown): Promise<unknown>;
  }
}
