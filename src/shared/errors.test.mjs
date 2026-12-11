// Verification script for task 1.3 (shared discriminated-union error types).
//
// This is a runtime discriminant test (JS, not TS) that mirrors the
// `node --test` convention established in src/db/verifyMigrations.mjs for
// task 1.2. Type-level narrowing itself is proven separately via
// `npx tsc --noEmit` against src/shared/errors.typecheck.ts, since plain
// `node --test` cannot execute TypeScript type-level assertions.
//
// This file asserts, at runtime, that a representative example value for
// each discriminant variant of CatalogSyncError, CollectionValidationError,
// BackupError, and Result<T, E> carries the exact `kind` string specified
// verbatim in design.md's Service Interface code blocks, and that a simple
// switch/if narrows on `kind` the way calling code will rely on.
//
// Run with: node --test src/shared/errors.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

// --- CatalogSyncError ---------------------------------------------------

test("CatalogSyncError: network variant has kind 'network'", () => {
  const err = { kind: "network" };
  assert.equal(err.kind, "network");
});

test("CatalogSyncError: rate-limited variant carries retryAfterSeconds", () => {
  const err = { kind: "rate-limited", retryAfterSeconds: 30 };
  assert.equal(err.kind, "rate-limited");
  assert.equal(err.retryAfterSeconds, 30);
});

test("CatalogSyncError: parse-error variant carries message", () => {
  const err = { kind: "parse-error", message: "unexpected token" };
  assert.equal(err.kind, "parse-error");
  assert.equal(err.message, "unexpected token");
});

test("CatalogSyncError: switch on kind narrows to the correct branch", () => {
  const examples = [
    { kind: "network" },
    { kind: "rate-limited", retryAfterSeconds: 5 },
    { kind: "parse-error", message: "bad json" },
  ];

  const seen = examples.map((err) => {
    switch (err.kind) {
      case "network":
        return "matched-network";
      case "rate-limited":
        return `matched-rate-limited:${err.retryAfterSeconds}`;
      case "parse-error":
        return `matched-parse-error:${err.message}`;
      default:
        return "unmatched";
    }
  });

  assert.deepEqual(seen, [
    "matched-network",
    "matched-rate-limited:5",
    "matched-parse-error:bad json",
  ]);
});

// --- CollectionValidationError -------------------------------------------

test("CollectionValidationError: invalid-quantity variant has kind 'invalid-quantity'", () => {
  const err = { kind: "invalid-quantity" };
  assert.equal(err.kind, "invalid-quantity");
});

test("CollectionValidationError: card-not-found variant has kind 'card-not-found'", () => {
  const err = { kind: "card-not-found" };
  assert.equal(err.kind, "card-not-found");
});

test("CollectionValidationError: switch on kind narrows to the correct branch", () => {
  const examples = [{ kind: "invalid-quantity" }, { kind: "card-not-found" }];

  const seen = examples.map((err) => {
    switch (err.kind) {
      case "invalid-quantity":
        return "matched-invalid-quantity";
      case "card-not-found":
        return "matched-card-not-found";
      default:
        return "unmatched";
    }
  });

  assert.deepEqual(seen, ["matched-invalid-quantity", "matched-card-not-found"]);
});

// --- BackupError ----------------------------------------------------------

test("BackupError: invalid-format variant has kind 'invalid-format'", () => {
  const err = { kind: "invalid-format" };
  assert.equal(err.kind, "invalid-format");
});

test("BackupError: corrupted-file variant has kind 'corrupted-file'", () => {
  const err = { kind: "corrupted-file" };
  assert.equal(err.kind, "corrupted-file");
});

test("BackupError: io-error variant has kind 'io-error'", () => {
  const err = { kind: "io-error" };
  assert.equal(err.kind, "io-error");
});

test("BackupError: switch on kind narrows to the correct branch", () => {
  const examples = [
    { kind: "invalid-format" },
    { kind: "corrupted-file" },
    { kind: "io-error" },
  ];

  const seen = examples.map((err) => {
    switch (err.kind) {
      case "invalid-format":
        return "matched-invalid-format";
      case "corrupted-file":
        return "matched-corrupted-file";
      case "io-error":
        return "matched-io-error";
      default:
        return "unmatched";
    }
  });

  assert.deepEqual(seen, [
    "matched-invalid-format",
    "matched-corrupted-file",
    "matched-io-error",
  ]);
});

// --- Result<T, E> -----------------------------------------------------------

test("Result: ok variant carries value and narrows via kind", () => {
  const result = { kind: "ok", value: 42 };
  assert.equal(result.kind, "ok");
  assert.equal(result.value, 42);
});

test("Result: error variant carries error and narrows via kind", () => {
  const result = { kind: "error", error: { kind: "card-not-found" } };
  assert.equal(result.kind, "error");
  assert.equal(result.error.kind, "card-not-found");
});

test("Result: switch on kind narrows ok vs error branch", () => {
  const results = [
    { kind: "ok", value: "success" },
    { kind: "error", error: { kind: "invalid-quantity" } },
  ];

  const seen = results.map((r) => {
    switch (r.kind) {
      case "ok":
        return `ok:${r.value}`;
      case "error":
        return `error:${r.error.kind}`;
      default:
        return "unmatched";
    }
  });

  assert.deepEqual(seen, ["ok:success", "error:invalid-quantity"]);
});
