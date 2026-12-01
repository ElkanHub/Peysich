/** BMS (mNotify) v2 SMS. Keep the API key and message body out of errors. */
export const mnotifyConfigured = () => !!process.env.MNOTIFY_API_KEY?.trim() && !!process.env.MNOTIFY_SENDER_ID?.trim();

type SmsResponse = {
  status?: string;
  code?: string;
  summary?: {
    _id?: string;
    total_sent?: number;
    total_rejected?: number;
    international_dropped?: number;
  };
};

/** One SMS from the shared sender ID (MNOTIFY_SENDER_ID, e.g. "SchoolSpec");
 *  the school's name is in the text itself. */
export async function sendMnotify(opts: { to: string; body: string }): Promise<{ providerId?: string }> {
  if (!mnotifyConfigured()) throw new Error("mNotify SMS is not configured");
  const res = await fetch(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(process.env.MNOTIFY_API_KEY!)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: [opts.to],
      sender: process.env.MNOTIFY_SENDER_ID!.trim().slice(0, 11),
      message: opts.body,
      is_schedule: false,
      schedule_date: "",
    }),
  });
  if (!res.ok) throw new Error(`mNotify HTTP ${res.status}`);
  const data = await res.json().catch(() => null) as SmsResponse | null;
  if (data?.status !== "success" || data.code !== "2000" || data.summary?.total_sent !== 1 ||
      data.summary.total_rejected || data.summary.international_dropped || !data.summary._id) {
    throw new Error(`mNotify did not accept the SMS (code ${data?.code ?? "unknown"})`);
  }
  return { providerId: data.summary._id };
}

export async function mnotifyBalance(): Promise<string | null> {
  if (!mnotifyConfigured()) return null;
  try {
    const res = await fetch(`https://api.mnotify.com/api/balance/sms?key=${encodeURIComponent(process.env.MNOTIFY_API_KEY!)}`);
    if (!res.ok) return null;
    const data = await res.json() as { status?: string; balance?: number | string };
    return data.status === "success" && data.balance != null ? String(data.balance) : null;
  } catch { return null; }
}
