import test from "node:test";
import assert from "node:assert/strict";
import { seal, open, randomKeyB64url } from "../src/autopilot/tokens.mjs";

test("sealed tokens round-trip and are not readable in storage", async () => {
  const key = randomKeyB64url();
  const sealed = await seal(key, "1//refresh-token-value");
  assert.ok(!sealed.includes("refresh-token-value"));
  assert.match(sealed, /^v1\./);
  assert.equal(await open(key, sealed), "1//refresh-token-value");
});

test("the same plaintext seals differently every time", async () => {
  const key = randomKeyB64url();
  const a = await seal(key, "same");
  const b = await seal(key, "same");
  assert.notEqual(a, b);
});

test("a tampered or wrong-key value is rejected", async () => {
  const key = randomKeyB64url();
  const sealed = await seal(key, "secret");
  const parts = sealed.split(".");
  const flipped = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -4)}AAAA`;
  await assert.rejects(() => open(key, flipped));
  await assert.rejects(() => open(randomKeyB64url(), sealed));
  await assert.rejects(() => open(key, "garbage"));
});
