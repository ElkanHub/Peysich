# One layout, everywhere

Learn one page and you know them all. Every page of the school app follows these
rules, so nobody has to look for things twice. When you add a page, follow them;
when you cannot, say why here.

## The page, top to bottom, always in this order

1. **The bar.** Back is its top left corner, on a phone and on a computer, and it
   names the place it goes to ("‹ Students"). Pages in the menu have no Back; the
   school's name is there instead. `src/ui/where.ts` is the one table that says
   what sits under what. Never put a back link in a page.
2. **The name of the page, and one main button** on its right. One. The thing most
   people came to do.
3. **One line** saying what the page is for, and "Show me how".
4. **Tabs**, if the page has parts. Never further down, never at the side.
5. **What narrows it down**: class, term, search.
6. **The content.** To read, not to fill in. A line you can open has an arrow.

## The panel: anything to fill in slides out from the right

`Sheet`, `SheetForm`, `SheetFoot`, `SheetRemove` in `src/ui/sheet.tsx`.

- The name of the job at the top left, **Close** at the top right.
- **Cancel, then the button that does it, along the bottom.** They do not scroll
  away. The button says what it does: "Add book", not "Submit".
- Things only to read or look at have Close and nothing at the bottom.
- `?open=<id>` in an address opens a panel. Search, the setup steps and links from
  other pages lead straight into the form that way.

## Principles

1. **Typing is never lost.** A refused save keeps the panel open with everything
   still in it and the reason on top. Leaving with something typed asks first.
2. **It closes by itself when it is done**, and a sentence says what happened.
3. **One panel at a time.** A panel never opens another; it can only ask a question.
4. **Escape, a tap outside, and Android's back button close the panel, not the page.**
5. **Taking away never looks like saving.** It is red, away from Save, and says what
   goes with it before anything happens. What can be undone offers Undo.
6. **Money, messages and locks ask once more**, with the real numbers.
   On a phone the question sits along the bottom, where Save is; on a computer, in the middle.
7. **Back goes where you came from**, at the line you had scrolled to. Changing a
   filter or a tab is not a step back.
8. **Same words for the same thing.** Add, Change, Remove, Save, Cancel, Close.

## What stays on the page, and why

- The register, the score sheet, the skills grid and the fee amounts: a whole class
  is typed in one go, and the grid *is* the page.
- Close the year, and importing a sheet: long jobs done once, needing the full width.
- The computer view of Who teaches what: teachers are dragged onto a grid.
- Search boxes and filters. They change what is shown, not what is kept.
- The operations console (`/platform`) has Back in the same place; its forms are
  still on its pages.

Checks: `pnpm run check:where` proves every page's way back.
