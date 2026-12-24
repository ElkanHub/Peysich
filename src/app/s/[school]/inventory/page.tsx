import { eq } from "drizzle-orm";
import { db } from "@/db";
import { inventoryItems } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { addItem, adjustQty } from "./actions";
import { Card, Empty, Field, PageHeader, Row, RowList, inputCls, btnCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

const step = "flex h-11 w-11 items-center justify-center rounded-md border border-border text-[20px] leading-none hover:bg-muted";

export default async function Inventory({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireModule(slug, "inventory", ["admin"]);
  const rows = await db.select().from(inventoryItems)
    .where(eq(inventoryItems.schoolId, school.id)).orderBy(inventoryItems.name);

  return (
    <div className="max-w-2xl">
      <PageHeader title="Inventory" sub="What the school owns, and how many." />
      {rows.length > 0 ? (
        <RowList>
          {rows.map((i) => (
            <Row key={i.id} title={i.name} sub={i.location ?? undefined} trailing={<>
              <form action={adjustQty.bind(null, slug, i.id, -1)}><SubmitButton title={`One fewer ${i.name}`} className={step} pendingText="…">−</SubmitButton></form>
              <b className="min-w-9 text-center text-[17px]" data-nums="">{i.quantity}</b>
              <form action={adjustQty.bind(null, slug, i.id, 1)}><SubmitButton title={`One more ${i.name}`} className={step} pendingText="…">+</SubmitButton></form>
            </>} />
          ))}
        </RowList>
      ) : <Empty art="empty-students" title="Nothing counted yet" hint="Keep count of desks, chairs, textbooks and anything else the school owns." />}
      <Card className="mt-5">
        <h2 className="text-[16px] font-semibold">Add something</h2>
        <form action={addItem.bind(null, slug)} className="mt-3 grid grid-cols-[1fr_6rem] gap-3 sm:grid-cols-[2fr_2fr_6rem_auto] sm:items-end">
          <Field label="What is it?"><input name="name" required placeholder="Dual desks" className={inputCls} /></Field>
          <div className="sm:order-2"><Field label="How many"><input name="quantity" type="number" min={0} defaultValue={1} required className={inputCls} /></Field></div>
          <div className="max-sm:col-span-2 sm:order-1"><Field label="Where is it kept?" optional><input name="location" placeholder="Store room" className={inputCls} /></Field></div>
          <SubmitButton className={btnCls + " max-sm:col-span-2 sm:order-3"} pendingText="Adding…">Add</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
