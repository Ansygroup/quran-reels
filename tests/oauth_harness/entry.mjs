/* Harness محلي فقط — مش جزء من الـWorker المنشور (main في wrangler.jsonc هو src/worker.js).
   بيحقن uid ثابت بدل التحقق من Firebase، وبيشغّل نفس راوتات الأوتوبايلوت الحقيقية. */
import { handleAutopilot, signState } from "../../src/autopilot/routes.mjs";
import { __setUserVerifierForTests } from "../../src/autopilot/routes.mjs";

const HARNESS_UID = "harness-uid";
__setUserVerifierForTests(async () => HARNESS_UID);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/__sign_expired") {
      const state = await signState(env, { uid: HARNESS_UID, exp: Date.now() - 1000, n: crypto.randomUUID() });
      return Response.json({ state });
    }
    const res = await handleAutopilot(request, env, url);
    return res || new Response("no route", { status: 404 });
  },
};
