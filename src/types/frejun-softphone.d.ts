/**
 * The calling SDK ships no types of its own.
 *
 * Declared as loosely as honesty allows: the shapes this app relies on live in
 * `use-softphone.ts`, where they are checked at the boundary. Restating the whole SDK
 * here would be inventing a contract we cannot keep in step with the package.
 */
declare module "@frejun/softphone-web-sdk" {
  export const Softphone: new () => unknown;
  export const Exceptions: Record<string, unknown>;
}
