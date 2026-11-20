/**
 * The only globals code in `src/portable` may use, so also the list a host runtime must provide.
 * Each is a web standard that Node 20 and later, Deno, Bun and worker runtimes ship. The project
 * loads no Node and no DOM types, so any other global fails to compile.
 */

interface AbortSignal {
  readonly aborted: boolean;
  addEventListener(type: "abort", listener: () => void, options?: { readonly once?: boolean }): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

interface AbortController {
  readonly signal: AbortSignal;
  abort(): void;
}
declare const AbortController: { prototype: AbortController; new (): AbortController };

interface Headers {
  get(name: string): string | null;
}

interface ReadableStream {
  cancel(): Promise<void>;
}

interface RequestInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

interface Request {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
}
declare const Request: { prototype: Request; new (input: string, init?: RequestInit): Request };

interface ResponseInit {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
}

interface Response {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: Headers;
  readonly body: ReadableStream | null;
  json(): Promise<unknown>;
  text(): Promise<string>;
}
declare const Response: { prototype: Response; new (body?: string | Uint8Array<ArrayBuffer> | null, init?: ResponseInit): Response };

declare function fetch(input: string | URL, init?: RequestInit): Promise<Response>;

interface URLSearchParams {
  get(name: string): string | null;
  set(name: string, value: string): void;
}

interface URL {
  readonly href: string;
  readonly pathname: string;
  readonly searchParams: URLSearchParams;
}
declare const URL: { prototype: URL; new (url: string, base?: string | URL): URL };

interface TextEncoder {
  encode(input: string): Uint8Array<ArrayBuffer>;
}
declare const TextEncoder: { prototype: TextEncoder; new (): TextEncoder };

interface TextDecoder {
  decode(input: Uint8Array): string;
}
declare const TextDecoder: { prototype: TextDecoder; new (): TextDecoder };

interface SubtleCrypto {
  digest(algorithm: "SHA-256", data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
}

interface Crypto {
  readonly subtle: SubtleCrypto;
  getRandomValues<T extends Uint8Array<ArrayBuffer>>(array: T): T;
}
declare const crypto: Crypto;

declare function setTimeout(handler: () => void, timeout: number): unknown;
declare function clearTimeout(id: unknown): void;
