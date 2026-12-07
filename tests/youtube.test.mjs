import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAuthUrl, buildVideoBody, uploadVideo, classifyFailure, UploadError,
  SCOPES, UPLOAD_SCOPE, READ_SCOPE,
} from "../src/autopilot/youtube.mjs";

test("the consent URL asks for offline access and only the two needed scopes", () => {
  const url = new URL(buildAuthUrl({
    clientId: "cid", redirectUri: "https://quranreels.chatora.us.ci/api/oauth/callback", state: "st",
  }));
  assert.equal(url.searchParams.get("scope"), SCOPES);
  assert.ok(url.searchParams.get("scope").includes(UPLOAD_SCOPE));
  assert.ok(url.searchParams.get("scope").includes(READ_SCOPE));
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent");
  assert.equal(url.searchParams.get("state"), "st");
  assert.equal(url.searchParams.get("redirect_uri"), "https://quranreels.chatora.us.ci/api/oauth/callback");
});

test("the upload body is private with publishAt, and tags are cleaned", () => {
  const body = buildVideoBody({
    title: "x".repeat(200),
    description: "desc",
    tags: "#quran #shorts تقوى",
    publishAt: "2026-12-07T16:00:00.000Z",
  });
  assert.equal(body.status.privacyStatus, "private");
  assert.equal(body.status.publishAt, "2026-12-07T16:00:00.000Z");
  assert.equal(body.snippet.title.length, 100);
  assert.deepEqual(body.snippet.tags, ["quran", "shorts", "تقوى"]);
  assert.equal(body.status.selfDeclaredMadeForKids, false);
});

test("error classification drives the retry decision", () => {
  assert.equal(classifyFailure(401, "").kind, "auth");
  assert.equal(classifyFailure(400, '{"error":"invalid_grant"}').kind, "auth");
  assert.equal(classifyFailure(403, '{"error":{"errors":[{"reason":"quotaExceeded"}]}}').kind, "quota");
  assert.equal(classifyFailure(403, '{"reason":"rateLimitExceeded"}').kind, "retry");
  assert.equal(classifyFailure(429, "").kind, "retry");
  assert.equal(classifyFailure(503, "").kind, "retry");
  assert.equal(classifyFailure(400, '{"reason":"invalidTitle"}').kind, "permanent");
});

function fakeFetch({ initStatus = 200, putStatus = 200, location = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc", putBody = '{"id":"vid123","status":{"uploadStatus":"uploaded","privacyStatus":"private"}}', throwOnPut = false } = {}) {
  const calls = [];
  const impl = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method, body: opts.body, headers: opts.headers });
    if (String(url).includes("/upload/youtube/v3/videos") && opts.method === "POST") {
      return new Response(initStatus === 200 ? "" : '{"error":{"errors":[{"reason":"quotaExceeded"}]}}', {
        status: initStatus,
        headers: initStatus === 200 ? { location } : {},
      });
    }
    if (opts.method === "PUT") {
      if (throwOnPut) throw new Error("socket hang up");
      return new Response(putBody, { status: putStatus });
    }
    throw new Error(`unexpected ${opts.method} ${url}`);
  };
  return { impl, calls };
}

test("a successful upload returns the video id and the shorts URL", async () => {
  const f = fakeFetch();
  const out = await uploadVideo({
    accessToken: "at", bytes: new Uint8Array([1, 2, 3]), meta: { title: "t" },
    publishAt: "2026-12-07T16:00:00.000Z", fetchImpl: f.impl,
  });
  assert.equal(out.videoId, "vid123");
  assert.equal(out.url, "https://www.youtube.com/shorts/vid123");
  const initBody = JSON.parse(f.calls[0].body);
  assert.equal(initBody.status.publishAt, "2026-12-07T16:00:00.000Z");
  assert.equal(f.calls[0].headers["x-upload-content-length"], "3");
});

test("an upload session pointing somewhere else is refused", async () => {
  const f = fakeFetch({ location: "https://evil.example.com/upload/youtube/v3/videos" });
  await assert.rejects(
    () => uploadVideo({ accessToken: "at", bytes: new Uint8Array([1]), meta: { title: "t" }, fetchImpl: f.impl }),
    (e) => e instanceof UploadError && e.kind === "permanent" && e.phase === "init",
  );
});

test("a refused init is retryable-safe and a broken put is ambiguous", async () => {
  const quota = fakeFetch({ initStatus: 403 });
  await assert.rejects(
    () => uploadVideo({ accessToken: "at", bytes: new Uint8Array([1]), meta: {}, fetchImpl: quota.impl }),
    (e) => e.kind === "quota" && e.phase === "init",
  );
  const broken = fakeFetch({ throwOnPut: true });
  await assert.rejects(
    () => uploadVideo({ accessToken: "at", bytes: new Uint8Array([1]), meta: {}, fetchImpl: broken.impl }),
    (e) => e.kind === "unknown" && e.phase === "put",
  );
});

test("a 200 with no video id is not treated as success", async () => {
  const f = fakeFetch({ putBody: '{"status":{"uploadStatus":"uploaded"}}' });
  await assert.rejects(
    () => uploadVideo({ accessToken: "at", bytes: new Uint8Array([1]), meta: {}, fetchImpl: f.impl }),
    (e) => e.kind === "unknown",
  );
});

test("the channel read asks for the id and title only", async () => {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ items: [{ id: "c1", snippet: { title: "قناة" } }] }), { status: 200 });
  };
  const { fetchChannel } = await import("../src/autopilot/youtube.mjs");
  const out = await fetchChannel({ accessToken: "at", fetchImpl: impl });
  assert.equal(out.id, "c1");
  assert.equal(out.title, "قناة");
  assert.ok(calls[0].includes("fields=items(id,snippet/title)"), calls[0]);
  assert.ok(calls[0].includes("mine=true"));
});
