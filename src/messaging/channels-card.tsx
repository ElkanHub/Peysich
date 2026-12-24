import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { contactChannels } from "@/db/schema";
import { Card, StateArt, btnCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { unlinkTelegram } from "./contacts";
import { telegramLink } from "./providers/telegram";

/** Telegram for one guardian or staff member — on their record (the office)
 *  and under My account (the person). Every message that reaches someone on
 *  Telegram or the app is free; the rest go by SMS. `mine` changes the words. */
export async function ChannelsCard({ slug, ownerKind, ownerId, back, mine }: {
  slug: string; ownerKind: "guardian" | "staff"; ownerId: string; back: string; mine?: boolean;
}) {
  const [[c], tg] = await Promise.all([
    db.select().from(contactChannels)
      .where(and(eq(contactChannels.ownerKind, ownerKind), eq(contactChannels.ownerId, ownerId))),
    telegramLink(ownerKind, ownerId),
  ]);
  // nothing to link to: say nothing rather than show a card that cannot be used
  if (!c?.telegramChatId && !tg) return null;
  return (
    <Card>
      <div className="flex items-center gap-3">
        <StateArt name="reach-free" width={84} />
        <div>
          <h2 className="font-semibold">{mine ? "Get school messages free" : "Free messages on Telegram"}</h2>
          <p className="text-[14px] text-muted-foreground">
            {mine ? "Linked to Telegram or the app, messages reach you free. Otherwise they come by SMS."
              : "Linked to Telegram, every message reaches them free instead of by SMS."}
          </p>
        </div>
      </div>
      <div className="mt-3 border-t border-border pt-3">
        {c?.telegramChatId ? (
          <form action={unlinkTelegram.bind(null, slug, ownerKind, ownerId, back)} className="flex items-center justify-between gap-3 text-[15px]">
            <span><b className="text-success">Telegram is linked.</b> Messages come there free.</span>
            <SubmitButton className="text-[13px] text-danger underline-offset-2 hover:underline" pendingText="…">Unlink</SubmitButton>
          </form>
        ) : tg ? (
          <>
            <a href={tg} target="_blank" rel="noreferrer" className={btnCls + " w-full"}>
              {mine ? "Get messages on Telegram, free" : "Link Telegram"}
            </a>
            <p className="mt-1.5 text-[13px] text-muted-foreground">
              {mine ? "Opens Telegram. Tap Start there and you are done."
                : "Open this on the person's own phone and tap Start. They can also do it themselves under My account."}
            </p>
          </>
        ) : (
          <p className="text-[14px] text-muted-foreground">Telegram is not switched on yet.</p>
        )}
      </div>
    </Card>
  );
}
