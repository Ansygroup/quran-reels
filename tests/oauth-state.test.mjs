import test from "node:test";
import assert from "node:assert/strict";
import { signState, readState } from "../src/autopilot/routes.mjs";

const env = { OAUTH_STATE_KEY: "state-key-for-tests-only-32-bytes!" };

test("a signed state round-trips with its uid", async () => {
  const state = await signState(env, { uid: "u1", exp: Date.now() + 60_000, n: "abc" });
  const out = await readState(env, state);
  assert.equal(out.uid, "u1");
});

test("an expired state is refused", async () => {
  const state = await signState(env, { uid: "u1", exp: Date.now() - 1000 });
  assert.equal(await readState(env, state), null);
});

test("a tampered or foreign-signed state is refused", async () => {
  const state = await signState(env, { uid: "u1", exp: Date.now() + 60_000 });
  const [body] = state.split(".");
  const forged = `${body}.${"A".repeat(43)}`;
  assert.equal(await readState(env, forged), null);
  assert.equal(await readState({ OAUTH_STATE_KEY: "another-key-entirely" }, state), null);
  assert.equal(await readState(env, "garbage"), null);
});
