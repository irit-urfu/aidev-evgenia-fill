declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: string[]): unknown;
      get(...params: string[]): unknown;
      all(...params: string[]): unknown[];
    };
    close(): void;
  }
}

declare module 'node:crypto' {
  export function randomUUID(): string;
}

declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: 'utf8'): string;
  export function mkdirSync(path: string, options: { recursive: boolean }): void;
}

declare module 'node:path' {
  export function dirname(path: string): string;
}

declare module 'node:http' {
  export interface IncomingMessage extends AsyncIterable<Uint8Array> {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
  }
  export interface ServerResponse {
    writeHead(statusCode: number, headers?: Record<string, string>): this;
    setHeader(name: string, value: string): this;
    end(body?: string): this;
  }
  export interface Server {
    listen(port: number, host: string, callback: () => void): this;
    close(callback: () => void): this;
    address(): null | string | { port: number };
  }
  export function createServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Server;
}
