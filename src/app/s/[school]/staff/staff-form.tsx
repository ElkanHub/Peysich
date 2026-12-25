import { Field, inputCls } from "@/ui/kit";
import { SheetForm } from "@/ui/sheet";

/** Add staff: the three things a school knows on the first day. Employment,
 *  qualifications, pay, photo and signature are on their own page. */
export function StaffForm({ action, s }: {
  action: (f: FormData) => Promise<void>; s?: { name: string; phone: string | null; staffType: string };
}) {
  return (
    <SheetForm action={action} save="Save" className="gap-4">
      <Field label="Full name"><input name="name" required defaultValue={s?.name} className={inputCls} /></Field>
      <Field label="Phone"><input name="phone" type="tel" defaultValue={s?.phone ?? ""} placeholder="024 XXX XXXX" className={inputCls} /></Field>
      <Field label="What do they do?">
        <select name="staffType" defaultValue={s?.staffType ?? "teaching"} className={inputCls}>
          <option value="teaching">Teacher</option>
          <option value="admin">Office (fees, records)</option>
          <option value="support">Support (kitchen, security, drivers)</option>
        </select>
      </Field>
      <label className="flex min-h-11 items-center gap-2.5 text-[15.5px]">
        <input type="checkbox" name="sendLogin" defaultChecked /> Send them a login by SMS
      </label>
      <p className="text-[14px] text-muted-foreground">
        A teacher&apos;s login opens registers and score sheets for their classes; an office login opens Fees, Students and Parents.
        Support staff get no login. You can change this on their page.
      </p>
    </SheetForm>
  );
}
