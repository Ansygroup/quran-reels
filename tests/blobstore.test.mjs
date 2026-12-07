/*
 * طبقة التخزين بعد التحويل من R2 لـWorkers KV.
 * الحد الصلب في KV هو 25 MiB للقيمة، والحارس عندنا 24 MiB.
 * https://developers.cloudflare.com/kv/platform/limits/
 *
 * ⚠️ كل اللي هنا محاكاة لسلوك الـAPI الموثّق، مش namespace حقيقي.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { blobs, BLOB_MAX_BYTES, KV_VALUE_LIMIT, oversizeMessage, sizeLabel, LOCK_PREFIX } from "../src/autopilot/blobstore.mjs";
import { handleAutopilot } from "../src/autopilot/routes.mjs";
import * as S from "../src/autopilot/store.mjs";

const PROJECT = "booming-banner-477420-h3";
const TOKEN_KEY = "test-token-key-32-bytes-long-aaaa";

/** KV مزيّف: بيحفظ القيم كما هي، وبيدعم get(k, "arrayBuffer") والصفحات. */
class FakeKV {
  constructor({ pageSize = 0 } = {}) { this.map = new Map(); this.pageSize = pageSize; this.puts = 0; }
  #key(k) { if (typeof k !== "string") throw new Error(`KV key must be a string, got ${typeof k}`); return k; }
  async get(k, type) {
    const v = this.map.get(this.#key(k));
    if (v === undefined) return null;
    if (type === "arrayBuffer") {
      if (v instanceof ArrayBuffer) return v;
      if (ArrayBuffer.isView(v)) return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
      return new TextEncoder().encode(String(v)).buffer;
    }
    if (type === "json") return typeof v === "string" ? JSON.parse(v) : v;
    return typeof v === "string" ? v : new TextDecoder().decode(v);
  }
  async put(k, v) { this.puts++; this.map.set(this.#key(k), v); }
  async delete(k) { this.map.delete(this.#key(k)); }
  async list({ prefix = "", cursor } = {}) {
    const all = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    if (!this.pageSize) return { keys: all.map(name => ({ name })), list_complete: true, cursor: undefined };
    const slice = all.slice(start, start + this.pageSize);
    const done = start + this.pageSize >= all.length;
    return { keys: slice.map(name => ({ name })), list_complete: done, cursor: done ? undefined : String(start + this.pageSize) };
  }
}

test("KV: put/get/list/delete — نفس المحتوى، والقائمة فاضية بعد الحذف", async () => {
  const kv = new FakeKV();
  const store = blobs({ KV: kv });
  const bytes = new TextEncoder().encode("ريلز قرآن — اختبار").buffer;

  await store.put("vid:u1/a.mp4", bytes);
  const got = await store.get("vid:u1/a.mp4");
  const back = new Uint8Array(await got.arrayBuffer());
  console.log("read back bytes =", back.byteLength, "| equal =", Buffer.compare(Buffer.from(back), Buffer.from(new Uint8Array(bytes))) === 0);
  assert.deepEqual([...back], [...new Uint8Array(bytes)]);

  console.log("list(vid:) =", JSON.stringify(await store.list("vid:")));
  assert.deepEqual(await store.list("vid:"), ["vid:u1/a.mp4"]);

  await store.delete("vid:u1/a.mp4");
  assert.equal(await store.get("vid:u1/a.mp4"), null);
  assert.deepEqual(await store.list("vid:"), []);
});

test("KV: list على بادئة مفيش تحتها حاجة بيرجع {keys: []} ومش خطأ", async () => {
  const kv = new FakeKV();
  const raw = await kv.list({ prefix: "locks/" });
  console.log("raw kv.list({prefix:'locks/'}) =", JSON.stringify(raw));
  assert.deepEqual(raw.keys, []);
  assert.equal(raw.list_complete, true);
  assert.deepEqual(await blobs({ KV: kv }).list("locks/"), []);
  assert.deepEqual(await blobs({ KV: kv }).list(`${LOCK_PREFIX}nobody/`), []);
});

test("KV: القائمة بتتبع الصفحات لحد الآخر", async () => {
  const kv = new FakeKV({ pageSize: 2 });
  const store = blobs({ KV: kv });
  for (const name of ["a", "b", "c", "d", "e"]) await store.put(`vid:u1/${name}.mp4`, new ArrayBuffer(4));
  const all = await store.list("vid:");
  console.log("paged list =", JSON.stringify(all));
  assert.deepEqual(all, ["vid:u1/a.mp4", "vid:u1/b.mp4", "vid:u1/c.mp4", "vid:u1/d.mp4", "vid:u1/e.mp4"]);
});

test("حارس الحجم: أي فيديو أكبر من ٢٤ ميجا يترفض برسالة فيها الحجم والحد، وقبل أي كتابة", async () => {
  const kv = new FakeKV();
  const store = blobs({ KV: kv });
  assert.equal(BLOB_MAX_BYTES, 24 * 1024 * 1024);
  assert.equal(KV_VALUE_LIMIT, 25 * 1024 * 1024);
  assert.ok(BLOB_MAX_BYTES < KV_VALUE_LIMIT, "الحارس أقل من حد كلاودفلير");

  const tooBig = new ArrayBuffer(BLOB_MAX_BYTES + 1);
  let err;
  try { await store.put("vid:u1/big.mp4", tooBig); } catch (e) { err = e; }
  console.log("rejected with =", err && err.message, "| kind =", err && err.kind);
  assert.ok(err, "لازم يترفض");
  assert.equal(err.kind, "too_large");
  assert.match(err.message, /٢٤/);
  assert.match(err.message, /ميجا/);
  assert.equal(kv.puts, 0, "مفيش أي كتابة حصلت");
  assert.equal(await store.get("vid:u1/big.mp4"), null);

  console.log("sizeLabel(25MB+1) =", sizeLabel(BLOB_MAX_BYTES + 1));
  assert.equal(oversizeMessage(30 * 1024 * 1024).includes("٣٠"), true);
});

/* ---- API: الرفض بيحصل على مستوى الطلب، بتوكن موقّع ---- */
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));

async function makeSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const kid = `k-${Math.random().toString(36).slice(2)}`;
  return {
    kid,
    jwk: { kty: jwk.kty, n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" },
    sign: async (t) => b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(t)))),
  };
}

async function idToken(signer, uid) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: "RS256", kid: signer.kid, typ: "JWT" });
  const body = enc({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid,
    iat: now - 10, exp: now + 600,
  });
  return `${head}.${body}.${await signer.sign(`${head}.${body}`)}`;
}

test("POST /api/publish: ٢٥ ميجا → 413 بالعربي، وملف صغير → 200 ومحفوظ في KV", async () => {
  const kv = new FakeKV();
  const signer = await makeSigner();
  const env = { KV: kv, TOKEN_KEY, FIREBASE_PROJECT_ID: PROJECT };
  globalThis.fetch = async (url) => {
    if (String(url).includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [signer.jwk] }), { status: 200 });
    }
    throw new Error(`unexpected ${url}`);
  };
  const upload = async (size) => {
    const fd = new FormData();
    fd.append("video", new File([new Uint8Array(size)], "reel.mp4", { type: "video/mp4" }));
    fd.append("title", "اختبار");
    const req = new Request("https://quranreels.chatora.us.ci/api/publish", {
      method: "POST",
      headers: { authorization: `Bearer ${await idToken(signer, "u1")}` },
      body: fd,
    });
    const res = await handleAutopilot(req, env, new URL(req.url));
    return { status: res.status, body: await res.json() };
  };

  const big = await upload(25 * 1024 * 1024);
  console.log("25MB →", big.status, JSON.stringify(big.body));
  assert.equal(big.status, 413);
  assert.match(big.body.error, /٢٥/);
  assert.match(big.body.error, /٢٤/);
  assert.equal(big.body.limit_bytes, BLOB_MAX_BYTES);
  assert.equal([...kv.map.keys()].filter(k => k.startsWith("vid:")).length, 0, "مفيش blob اتكتب");

  const ok = await upload(1024 * 1024);
  console.log("1MB →", ok.status, JSON.stringify(ok.body));
  assert.equal(ok.status, 200);
  const keys = [...kv.map.keys()].filter(k => k.startsWith("vid:"));
  console.log("blob keys =", JSON.stringify(keys));
  assert.equal(keys.length, 1);
  assert.equal(kv.map.get(keys[0]).byteLength, 1024 * 1024);

  const lib = await S.getLibrary(kv, "u1");
  console.log("library entry =", JSON.stringify({ blob_key: lib[0].blob_key, bytes: lib[0].bytes }));
  assert.equal(lib[0].blob_key, keys[0]);
  assert.equal(S.blobKeyOf(lib[0]), keys[0]);
});
