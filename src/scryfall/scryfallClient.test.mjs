// Verification script for task 2.1 (ScryfallClient: bulk-data metadata fetch
// + streaming JSONL download).
//
// Follows the `node --test` convention established in src/db/verifyMigrations.mjs
// (task 1.2) and src/shared/errors.test.mjs (task 1.3). This project has no
// tsx/ts-node loader configured, so runtime behavior is exercised here against
// the compiled-equivalent plain-JS logic path by importing the .ts source
// directly is not possible under plain `node --test`; instead this test
// imports the implementation via Node's experimental TS stripping support
// available in Node 26 (`node --test` can load .ts files directly when the
// project has no type-only syntax incompatible with erasable syntax mode).
// See scryfallClient.ts for the implementation under test.
//
// Run with: node --test src/scryfall/scryfallClient.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchBulkDataMetadata, streamAllCards } from "./scryfallClient.ts";

// --- Test helpers -----------------------------------------------------------

function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function makeBulkDataListing(overrides = {}) {
  return {
    object: "list",
    data: [
      {
        object: "bulk_data",
        id: "27bf3214-1271-490b-bbb4-f0e7b1a94fa2",
        uri: "https://api.scryfall.com/bulk-data/27bf3214",
        type: "oracle_cards",
        name: "Oracle Cards",
        description: "...",
        download_uri: "https://data.scryfall.io/oracle-cards.json",
        jsonl_download_uri: "https://data.scryfall.io/oracle-cards.jsonl",
        size: 1000,
        content_type: "application/json",
        content_encoding: "gzip",
        updated_at: "2026-07-01T09:00:00.000+00:00",
      },
      {
        object: "bulk_data",
        id: "d3b1b0b4-3b1b-4b1b-8b1b-3b1b4b1b8b1b",
        uri: "https://api.scryfall.com/bulk-data/d3b1b0b4",
        type: "all_cards",
        name: "All Cards",
        description: "...",
        download_uri: "https://data.scryfall.io/all-cards.json",
        jsonl_download_uri: "https://data.scryfall.io/all-cards.jsonl",
        size: 2560000000,
        content_type: "application/json",
        content_encoding: "gzip",
        updated_at: "2026-07-06T21:15:30.000+00:00",
        ...overrides,
      },
    ],
  };
}

function withMockedFetch(impl, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = impl;
  return (async () => {
    try {
      return await fn();
    } finally {
      globalThis.fetch = originalFetch;
    }
  })();
}

// --- fetchBulkDataMetadata ---------------------------------------------------

test("fetchBulkDataMetadata: resolves all_cards download_uri and updated_at on success", async () => {
  await withMockedFetch(
    async (url) => {
      assert.equal(url, "https://api.scryfall.com/bulk-data");
      return jsonResponse(makeBulkDataListing());
    },
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "ok");
      assert.equal(result.value.downloadUri, "https://data.scryfall.io/all-cards.json");
      assert.equal(result.value.updatedAt.toISOString(), new Date("2026-07-06T21:15:30.000+00:00").toISOString());
    },
  );
});

test("fetchBulkDataMetadata: maps network failure (fetch throws) to CatalogSyncError network", async () => {
  await withMockedFetch(
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "network");
    },
  );
});

test("fetchBulkDataMetadata: maps HTTP 429 to CatalogSyncError rate-limited with retryAfterSeconds", async () => {
  await withMockedFetch(
    async () =>
      new Response("rate limited", {
        status: 429,
        headers: { "retry-after": "45" },
      }),
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "rate-limited");
      assert.equal(result.error.retryAfterSeconds, 45);
    },
  );
});

test("fetchBulkDataMetadata: defaults retryAfterSeconds when 429 has no Retry-After header", async () => {
  await withMockedFetch(
    async () => new Response("rate limited", { status: 429 }),
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "rate-limited");
      assert.equal(typeof result.error.retryAfterSeconds, "number");
      assert.ok(result.error.retryAfterSeconds > 0);
    },
  );
});

test("fetchBulkDataMetadata: maps other non-2xx HTTP status to CatalogSyncError network", async () => {
  await withMockedFetch(
    async () => new Response("server error", { status: 500 }),
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "network");
    },
  );
});

test("fetchBulkDataMetadata: maps malformed JSON body to CatalogSyncError parse-error", async () => {
  await withMockedFetch(
    async () => new Response("not json{{{", { status: 200 }),
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "parse-error");
      assert.equal(typeof result.error.message, "string");
    },
  );
});

test("fetchBulkDataMetadata: maps a listing missing the all_cards entry to CatalogSyncError parse-error", async () => {
  await withMockedFetch(
    async () =>
      jsonResponse({
        object: "list",
        data: [
          {
            object: "bulk_data",
            id: "x",
            uri: "https://api.scryfall.com/bulk-data/x",
            type: "oracle_cards",
            name: "Oracle Cards",
            description: "...",
            download_uri: "https://data.scryfall.io/oracle-cards.json",
            jsonl_download_uri: "https://data.scryfall.io/oracle-cards.jsonl",
            size: 1,
            content_type: "application/json",
            content_encoding: "gzip",
            updated_at: "2026-07-01T09:00:00.000+00:00",
          },
        ],
      }),
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "parse-error");
    },
  );
});

test("fetchBulkDataMetadata: maps a listing whose all_cards entry has an invalid updated_at to parse-error", async () => {
  await withMockedFetch(
    async () => jsonResponse(makeBulkDataListing({ updated_at: "not-a-date" })),
    async () => {
      const result = await fetchBulkDataMetadata();
      assert.equal(result.kind, "error");
      assert.equal(result.error.kind, "parse-error");
    },
  );
});

// --- streamAllCards -----------------------------------------------------------

function jsonlStreamResponse(lines, init = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(line + "\n"));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, ...init });
}

test("streamAllCards: yields one parsed row per JSONL line", async () => {
  await withMockedFetch(
    async (url) => {
      assert.equal(url, "https://data.scryfall.io/all-cards.json");
      return jsonlStreamResponse([
        JSON.stringify({ id: "1", lang: "en", name: "Lightning Bolt" }),
        JSON.stringify({ id: "2", lang: "ja", name: "稲妻" }),
      ]);
    },
    async () => {
      const rows = [];
      for await (const row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
        rows.push(row);
      }
      assert.deepEqual(rows, [
        { id: "1", lang: "en", name: "Lightning Bolt" },
        { id: "2", lang: "ja", name: "稲妻" },
      ]);
    },
  );
});

test("streamAllCards: handles JSONL lines split across multiple stream chunks", async () => {
  await withMockedFetch(
    async () => {
      const encoder = new TextEncoder();
      const fullLine = JSON.stringify({ id: "1", lang: "en", name: "Lightning Bolt" }) + "\n";
      const splitPoint = 10;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(fullLine.slice(0, splitPoint)));
          controller.enqueue(encoder.encode(fullLine.slice(splitPoint)));
          controller.close();
        },
      });
      return new Response(body, { status: 200 });
    },
    async () => {
      const rows = [];
      for await (const row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
        rows.push(row);
      }
      assert.deepEqual(rows, [{ id: "1", lang: "en", name: "Lightning Bolt" }]);
    },
  );
});

test("streamAllCards: skips blank lines (trailing newline at EOF)", async () => {
  await withMockedFetch(
    async () =>
      jsonlStreamResponse([JSON.stringify({ id: "1", lang: "en", name: "Bolt" }), ""]),
    async () => {
      const rows = [];
      for await (const row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
        rows.push(row);
      }
      assert.deepEqual(rows, [{ id: "1", lang: "en", name: "Bolt" }]);
    },
  );
});

test("streamAllCards: throws CatalogSyncError network when fetch throws", async () => {
  await withMockedFetch(
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => {
      await assert.rejects(
        async () => {
          for await (const _row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
            // no-op
          }
        },
        (err) => {
          assert.equal(err.kind, "network");
          return true;
        },
      );
    },
  );
});

test("streamAllCards: throws CatalogSyncError rate-limited on HTTP 429", async () => {
  await withMockedFetch(
    async () =>
      new Response("rate limited", {
        status: 429,
        headers: { "retry-after": "12" },
      }),
    async () => {
      await assert.rejects(
        async () => {
          for await (const _row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
            // no-op
          }
        },
        (err) => {
          assert.equal(err.kind, "rate-limited");
          assert.equal(err.retryAfterSeconds, 12);
          return true;
        },
      );
    },
  );
});

test("streamAllCards: throws CatalogSyncError network on non-2xx, non-429 HTTP status", async () => {
  await withMockedFetch(
    async () => new Response("server error", { status: 503 }),
    async () => {
      await assert.rejects(
        async () => {
          for await (const _row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
            // no-op
          }
        },
        (err) => {
          assert.equal(err.kind, "network");
          return true;
        },
      );
    },
  );
});

test("streamAllCards: throws CatalogSyncError parse-error on malformed JSONL line", async () => {
  await withMockedFetch(
    async () => jsonlStreamResponse(["not json{{{"]),
    async () => {
      await assert.rejects(
        async () => {
          for await (const _row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
            // no-op
          }
        },
        (err) => {
          assert.equal(err.kind, "parse-error");
          assert.equal(typeof err.message, "string");
          return true;
        },
      );
    },
  );
});

test("streamAllCards: throws CatalogSyncError network when response has no body", async () => {
  await withMockedFetch(
    async () => new Response(null, { status: 200 }),
    async () => {
      await assert.rejects(
        async () => {
          for await (const _row of streamAllCards("https://data.scryfall.io/all-cards.json")) {
            // no-op
          }
        },
        (err) => {
          assert.equal(err.kind, "network");
          return true;
        },
      );
    },
  );
});
