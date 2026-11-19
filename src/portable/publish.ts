/**
 * Redaction and publication: the only way to turn books into bytes a server may send.
 *
 * The constructor of `Published` is private, so a shell can obtain sendable bytes only through
 * `Published.publish`, which redacts and then refuses to return anything a secret survived in.
 */

import { decisionsPath, type Dashboard, type DecisionPage, type ResourcePath } from "../contract/dashboard";
import type { Books } from "../core/books";
import { deriveDashboard } from "../core/features";
import type { Secret } from "./secret";

export interface Resource {
  readonly body: Uint8Array<ArrayBuffer>;
  readonly etag: string;
}

export interface Secrets {
  readonly token: Secret | null;
  readonly accountId: Secret | null;
}

/** Thrown when a secret survives redaction. Names the resource, never the value. */
export class PublishRefused extends Error {}

const REDACTED_TOKEN = "[redacted]";

/** A strong ETag: the first 128 bits of the body's SHA-256, quoted. */
export async function etagOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `"${Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("")}"`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The two rules every check in this repo uses: the token anywhere, and the account id where no digit
 * touches it on either side (so an epoch timestamp that happens to contain those digits is not a match).
 */
export class SecretMatcher {
  readonly #token: string | null;
  readonly #accountId: string | null;
  readonly #account: RegExp | null;

  constructor(secrets: Secrets) {
    this.#token = secrets.token?.reveal() || null;
    this.#accountId = secrets.accountId?.reveal() || null;
    this.#account = this.#accountId === null ? null : new RegExp(`(?<![0-9])${escapeRegExp(this.#accountId)}(?![0-9])`, "g");
  }

  /** "••" and the last two digits, as the account is labelled. */
  get mask(): string | null {
    return this.#accountId === null ? null : `••${this.#accountId.slice(-2)}`;
  }

  redact(text: string): string {
    let out = text;
    if (this.#token !== null) out = out.split(this.#token).join(REDACTED_TOKEN);
    if (this.#account !== null && this.mask !== null) out = out.replace(this.#account, this.mask);
    return out;
  }

  /** Which secrets the text still holds. */
  found(text: string): readonly ("token" | "account id")[] {
    const found: ("token" | "account id")[] = [];
    if (this.#token !== null && text.includes(this.#token)) found.push("token");
    if (this.#account !== null) {
      this.#account.lastIndex = 0;
      if (this.#account.test(text)) found.push("account id");
      this.#account.lastIndex = 0;
    }
    return found;
  }
}

function redactTree(value: unknown, matcher: SecretMatcher): unknown {
  if (typeof value === "string") return matcher.redact(value);
  if (Array.isArray(value)) return value.map((item) => redactTree(item, matcher));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactTree(item, matcher)]));
  }
  return value;
}

/** A set of serialised, redacted resources. */
export class Published {
  readonly #resources: ReadonlyMap<ResourcePath, Resource>;

  private constructor(resources: ReadonlyMap<ResourcePath, Resource>) {
    this.#resources = resources;
  }

  /**
   * 1. Walk every string leaf of each resource before serialising (so a number such as an epoch
   *    timestamp or a dollar figure is never touched and the JSON stays valid).
   *    - token: replace any occurrence with "[redacted]"
   *    - account id: replace occurrences that have no digit on either side with "••" + last two
   *    `UntrustedJson` leaves are strings too, so a decision's `data` is covered.
   * 2. Set `dashboard.account.label` to "Paper ••<last two>".
   * 3. Serialise, then scan the bytes with the same two rules. A resource that still matches is
   *    not published: this throws `PublishRefused` and nothing is returned.
   */
  static async publish(dashboard: Dashboard, decisionPages: readonly DecisionPage[], secrets: Secrets): Promise<Published> {
    const matcher = new SecretMatcher(secrets);
    const labelled: Dashboard = { ...dashboard, account: { ...dashboard.account, label: matcher.mask === null ? "Paper" : `Paper ${matcher.mask}` } };
    const documents: [ResourcePath, unknown][] = [["dashboard.json", labelled], ...decisionPages.map((page): [ResourcePath, unknown] => [decisionsPath(page.date), page])];
    const encoder = new TextEncoder();
    const resources = new Map<ResourcePath, Resource>();
    for (const [path, document] of documents) {
      const text = JSON.stringify(redactTree(document, matcher));
      const leaked = matcher.found(text);
      if (leaked.length > 0) throw new PublishRefused(`refused to publish ${path}: the ${leaked.join(" and ")} survived redaction`);
      const body = encoder.encode(text);
      resources.set(path, { body, etag: await etagOf(body) });
    }
    return new Published(resources);
  }

  /** The twelve derivations, then `publish`. Both shells build their documents here. */
  static async fromBooks(books: Books, secrets: Secrets): Promise<Published> {
    const { dashboard, decisionPages } = deriveDashboard(books);
    return Published.publish(dashboard, decisionPages, secrets);
  }

  paths(): readonly ResourcePath[] {
    return [...this.#resources.keys()];
  }

  /** Null for an unknown path. The argument is a plain string because it comes from a URL. */
  get(path: string): Resource | null {
    return this.#resources.get(path as ResourcePath) ?? null;
  }
}
