/** The default branch of an exhaustive switch. Fails to compile when a union gains a member the switch lacks. */
export function assertNever(value: never): never {
  throw new Error(`unhandled case: ${JSON.stringify(value)}`);
}

/** `true` when A and B are the same type, otherwise `never`. Used as `const check: Exact<A, B> = true`. */
export type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
