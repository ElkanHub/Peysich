import assert from "node:assert/strict";
import { mnotifyConfigured, sendMnotify } from "./mnotify";

process.env.MNOTIFY_API_KEY = "test key";
process.env.MNOTIFY_SENDER_ID = "ApprovedID";
assert.equal(mnotifyConfigured(), true);

const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.mnotify.com/api/sms/quick?key=test%20key");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.recipient, ["0241234567"]);
    assert.equal(body.sender, "ApprovedID");
    assert.equal(body.message, "Test SMS");
    return Response.json({ status: "success", code: "2000", summary: { _id: "campaign-1", total_sent: 1, total_rejected: 0 } });
  };
  await sendMnotify({ to: "0241234567", body: "Test SMS" });

  globalThis.fetch = async () => Response.json({ status: "success", code: "2000", summary: { _id: "campaign-2", total_sent: 0, total_rejected: 1 } });
  await assert.rejects(sendMnotify({ to: "0241234567", body: "Test SMS" }), /did not accept/);
} finally {
  globalThis.fetch = originalFetch;
}

console.log("mNotify: accepted and rejected responses checked");
