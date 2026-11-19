/**
 * A value that must not reach a log, an error or the browser. `String(secret)`, template literals,
 * `JSON.stringify` and Node's `util.inspect` all give "[secret]". Only `reveal()` returns the value, and
 * it has two callers: the Authorization header in `mirror.ts` and the redactor in `publish.ts`.
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
    // util.inspect finds its hook under this registered symbol, so the class needs no Node import.
    Object.defineProperty(this, Symbol.for("nodejs.util.inspect.custom"), { value: () => "[secret]" });
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return "[secret]";
  }

  toJSON(): string {
    return "[secret]";
  }
}
