// Type-level proof for task 1.3's shared error types (src/shared/errors.ts).
//
// This file is checked by `npx tsc --noEmit` (part of the project's
// established validation command) as a compile-time proof that:
//   1. Each error type can be imported and constructed for every discriminant
//      variant named in design.md's Service Interface code blocks.
//   2. Narrowing on the `kind` field works correctly (TypeScript's control
//      flow analysis narrows the union to the matching member, and an
//      exhaustiveness check via `never` fails to compile if a variant is
//      missing or misnamed).
//
// It contains no runtime assertions (see errors.test.mjs for the runtime
// discriminant test); its only purpose is to fail `tsc` if the shapes in
// errors.ts ever drift from design.md.

import type {
  Result,
  CatalogSyncError,
  CollectionValidationError,
  BackupError,
} from "./errors";

function assertNever(x: never): never {
  throw new Error(`Unreachable: ${JSON.stringify(x)}`);
}

// --- CatalogSyncError: construct every variant, narrow exhaustively --------

const catalogSyncErrors: CatalogSyncError[] = [
  { kind: "network" },
  { kind: "rate-limited", retryAfterSeconds: 30 },
  { kind: "parse-error", message: "unexpected token" },
];

function describeCatalogSyncError(err: CatalogSyncError): string {
  switch (err.kind) {
    case "network":
      return "network";
    case "rate-limited":
      // Narrowed: retryAfterSeconds must be a number here.
      return `rate-limited:${err.retryAfterSeconds.toFixed(0)}`;
    case "parse-error":
      // Narrowed: message must be a string here.
      return `parse-error:${err.message.toUpperCase()}`;
    default:
      return assertNever(err);
  }
}

catalogSyncErrors.forEach(describeCatalogSyncError);

// --- CollectionValidationError ---------------------------------------------

const collectionValidationErrors: CollectionValidationError[] = [
  { kind: "invalid-quantity" },
  { kind: "card-not-found" },
];

function describeCollectionValidationError(
  err: CollectionValidationError,
): string {
  switch (err.kind) {
    case "invalid-quantity":
      return "invalid-quantity";
    case "card-not-found":
      return "card-not-found";
    default:
      return assertNever(err);
  }
}

collectionValidationErrors.forEach(describeCollectionValidationError);

// --- BackupError -------------------------------------------------------------

const backupErrors: BackupError[] = [
  { kind: "invalid-format" },
  { kind: "corrupted-file" },
  { kind: "io-error" },
];

function describeBackupError(err: BackupError): string {
  switch (err.kind) {
    case "invalid-format":
      return "invalid-format";
    case "corrupted-file":
      return "corrupted-file";
    case "io-error":
      return "io-error";
    default:
      return assertNever(err);
  }
}

backupErrors.forEach(describeBackupError);

// --- Result<T, E> ------------------------------------------------------------

function unwrapOrThrow<T, E>(result: Result<T, E>): T {
  switch (result.kind) {
    case "ok":
      // Narrowed: value must be T here.
      return result.value;
    case "error":
      // Narrowed: error must be E here.
      throw new Error(JSON.stringify(result.error));
    default:
      return assertNever(result);
  }
}

const okResult: Result<{ importedCount: number }, BackupError> = {
  kind: "ok",
  value: { importedCount: 10 },
};
const errorResult: Result<{ importedCount: number }, BackupError> = {
  kind: "error",
  error: { kind: "corrupted-file" },
};

unwrapOrThrow(okResult);
try {
  unwrapOrThrow(errorResult);
} catch {
  // Expected: errorResult throws.
}
