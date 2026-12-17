/**
 * Booking throttle (BOOK_LIMITER) and booking retention (BOOKING_RETENTION_DAYS).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "../src/index.js";
import { purgeOldBookings, purgeOldLogs } from "../src/observability.js";
import { createTestEnv, rows } from "./helpers/d1.js";

const AGENT = { "user-agent": "Mozilla/5.0 (compatible; GPTBot/1.2)", "content-type": "application/json" };
const ctx = { waitUntil: () => {} };

function limiter(allowed) {
  const seen = [];
  return { seen, async limit({ key }) { seen.push(key); return { success: seen.length <= allowed }; } };
}

async function book(env, slotId, ip = "203.0.113.5") {
  return worker.fetch(
    new Request("https://frontdoor.example.com/api/book", {
      method: "POST",
      headers: { ...AGENT, "cf-connecting-ip": ip },
      body: JSON.stringify({ slot_id: slotId, name: "Ada", email: "ada@example.com" }),
    }),
    env,
    ctx
  );
}

test("POST /api/book is throttled per IP when BOOK_LIMITER is bound, and the throttle is logged", async () => {
  const lim = limiter(1);
  const { env, sqlite } = createTestEnv({ BOOK_LIMITER: lim });
  const slots = rows(sqlite, "SELECT id FROM availability WHERE booked = 0 ORDER BY id LIMIT 2");
  assert.equal((await book(env, slots[0].id)).status, 201);
  const limited = await book(env, slots[1].id);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  const body = await limited.json();
  assert.equal(body.error.code, "rate_limited");
  assert.ok(body.error.next_action);
  assert.deepEqual(lim.seen, ["203.0.113.5", "203.0.113.5"]);
  assert.equal(rows(sqlite, "SELECT COUNT(*) AS n FROM bookings")[0].n, 1);
  assert.equal(rows(sqlite, "SELECT kind FROM incidents WHERE kind = 'rate_limit'").length, 1);
});

test("without a limiter, or with a broken one, bookings still go through", async () => {
  const { env, sqlite } = createTestEnv();
  const slot = rows(sqlite, "SELECT id FROM availability WHERE booked = 0 ORDER BY id LIMIT 1")[0].id;
  assert.equal((await book(env, slot)).status, 201);

  const broken = createTestEnv({ BOOK_LIMITER: { async limit() { throw new Error("down"); } } });
  const slot2 = rows(broken.sqlite, "SELECT id FROM availability WHERE booked = 0 ORDER BY id LIMIT 1")[0].id;
  assert.equal((await book(broken.env, slot2)).status, 201);
});

test("booking retention is off unless BOOKING_RETENTION_DAYS is set", async () => {
  const { env } = createTestEnv();
  assert.equal(await purgeOldBookings(env), null);
});

test("BOOKING_RETENTION_DAYS clears names and emails of old bookings but keeps the slot claimed", async () => {
  const { env, sqlite } = createTestEnv({ BOOKING_RETENTION_DAYS: "365" });
  const now = Date.UTC(2026, 11, 17);
  const t = Math.floor(now / 1000);
  const [a, b] = rows(sqlite, "SELECT id FROM availability WHERE booked = 0 ORDER BY id LIMIT 2");
  sqlite.exec(`UPDATE availability SET booked = 1 WHERE id IN (${a.id}, ${b.id})`);
  sqlite.exec(`INSERT INTO bookings (slot_id, name, email, notes, created_at) VALUES
    (${a.id}, 'Old', 'old@example.com', 'n', ${t - 400 * 86400}),
    (${b.id}, 'New', 'new@example.com', 'n', ${t - 10 * 86400})`);

  const result = await purgeOldLogs(env, now);
  assert.equal(result.bookings_anonymised, 1);
  assert.deepEqual(rows(sqlite, "SELECT name, email, notes FROM bookings ORDER BY id"), [
    { name: "(removed)", email: "(removed)", notes: null },
    { name: "New", email: "new@example.com", notes: "n" },
  ]);
  assert.equal(rows(sqlite, `SELECT booked FROM availability WHERE id = ${a.id}`)[0].booked, 1);
  // Running again changes nothing.
  assert.equal((await purgeOldBookings(env, now)).bookings_anonymised, 0);
});
