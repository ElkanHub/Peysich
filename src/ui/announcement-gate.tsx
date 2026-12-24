"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Megaphone, Loader2 } from "lucide-react";
import { acknowledgeAnnouncements } from "@/app/s/[school]/comms/actions";
import { btnCls } from "@/ui/kit";

type Item = { id: string; title: string; body: string; audience: string; date: string };

/** On-open notice: unread announcements take the screen once per browser
 *  session until acknowledged. While already in the app, new ones only bump
 *  the Announcements badge — no interruptions mid-task. */
export function AnnouncementGate({ slug, items }: { slug: string; items: Item[] }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!items.length) return;
    try {
      if (sessionStorage.getItem("schoolspec-ann-gate") === "shown") return;
      sessionStorage.setItem("schoolspec-ann-gate", "shown");
    } catch { /* private mode — show anyway */ }
    // a first-run tour is on screen: let it finish, then take the turn
    if (document.documentElement.hasAttribute("data-tour")) {
      const after = () => setOpen(true);
      window.addEventListener("schoolspec:tour-end", after, { once: true });
      return () => window.removeEventListener("schoolspec:tour-end", after);
    }
    const t = setTimeout(() => setOpen(true), 0);
    return () => clearTimeout(t);
  }, [items.length]);

  if (!open || !items.length) return null;

  const ack = () => start(async () => {
    const r = await acknowledgeAnnouncements(slug, items.map((i) => i.id))
      .catch(() => ({ ok: false }));
    if (r.ok) {
      setOpen(false);
      router.refresh(); // badge and feed pick up the acknowledgement at once
    } else {
      setFailed(true); // keep the notice up — nothing was saved
    }
  });

  return (
    <div data-gate="announcements" role="dialog" aria-modal="true" aria-label="Notices from the school" className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-card p-5 shadow-lg">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-primary">
            <Megaphone size={17} />
          </span>
          <div>
            <h2 className="font-semibold leading-tight">While you were away</h2>
            <p className="text-[13.5px] text-muted-foreground" data-nums="">
              {items.length === 1 ? "One notice" : `${items.length} notices`} from the school
            </p>
          </div>
        </div>
        <div className="space-y-2.5">
          {items.map((i) => (
            <div key={i.id} className="rounded-lg bg-muted/60 px-3.5 py-3">
              <p className="font-medium">{i.title}
                <span className="ml-2 text-[12.5px] font-normal text-muted-foreground">{i.audience} · {i.date}</span>
              </p>
              <p className="mt-0.5 text-[15px] text-muted-foreground">{i.body}</p>
            </div>
          ))}
        </div>
        {failed && (
          <p className="mt-3 rounded-md bg-danger/10 px-3 py-2 text-[13.5px] text-danger">
            That was not saved. Check your connection and try again.
          </p>
        )}
        <div className="sticky -bottom-5 -mx-5 -mb-5 mt-2 flex items-center justify-end gap-3 bg-card px-5 py-3">
          <button onClick={() => setOpen(false)} disabled={pending}
            className="min-h-10 px-3 text-[15px] font-medium text-muted-foreground hover:text-foreground">Later</button>
          <button onClick={ack} disabled={pending}
            className={btnCls + " inline-flex items-center gap-1.5 disabled:opacity-60"}>
            {pending && <Loader2 size={13} className="animate-spin" />}
            {pending ? "Saving…" : "I have read it"}
          </button>
        </div>
      </div>
    </div>
  );
}
