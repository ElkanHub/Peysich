/** mNotify request shape and acceptance rules — run: pnpm run check:mnotify
 *  fetch is stubbed: nothing is sent. */
import assert from "node:assert/strict";
import { mnotifyConfigured, sendMnotify } from "./mnotify";

delete process.env.MNOTIFY_API_KEY;
assert.equal(mnotifyConfigured(), false, "SMS queues until both keys exist");
process.env.MNOTIFY_API_KEY = "test key";
process.env.MNOTIFY_SENDER_ID = "ApprovedID";
assert.equal(mnotifyConfigured(), true);

const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.mnotify.com/api/sms/quick?key=test%20key");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.recipient, ["0241234567"]);
    assert.equal(body.sender, "ApprovedID"); // always the shared sender
    assert.equal(body.message, "Test SMS");
    return Response.json({ status: "success", code: "2000", summary: { _id: "campaign-1", total_sent: 1, total_rejected: 0 } });
  };
  assert.deepEqual(await sendMnotify({ to: "0241234567", body: "Test SMS" }), { providerId: "campaign-1" });

  globalThis.fetch = async () => Response.json({ status: "success", code: "2000", summary: { _id: "c2", total_sent: 0, total_rejected: 1 } });
  await assert.rejects(sendMnotify({ to: "0241234567", body: "Test SMS" }), /did not accept/);

  globalThis.fetch = async () => new Response("nope", { status: 401 });
  await assert.rejects(sendMnotify({ to: "0241234567", body: "Test SMS" }), /HTTP 401/);
} finally {
  globalThis.fetch = originalFetch;
}

console.log("mNotify: configuration, accepted and rejected responses checked");
