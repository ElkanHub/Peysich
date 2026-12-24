# How the app feels to use: audit and changes (December 2026)

Every school screen was opened on a phone (390 px wide) as a head, a teacher, a parent and a
student, and as a school that signed up a minute ago. Each was measured and used.

The test for each screen: **could someone who has never seen it say what it is for, and what to
do next, without asking?**

## What was wrong

1. **A new school landed on a full dashboard with nothing in it.** The setup list sat beside
   empty numbers, and each step opened a long settings page with no way back to the list.
2. **Too much on one screen.** Settings had 375 controls on one page, Scores 95 buttons, fee
   amounts 51. Everything was there; nothing stood out.
3. **Targets too small for a thumb.** Many links and buttons were under 36 px high.
4. **No way to go straight to something.** Finding a child took menu, list, search box, result.
5. **The office's words.** "Allocations", "slots", "intake settings", dates like 2026-12-08.
6. **Stacked banners** pushed the page's own content below the fold.
7. **Wide tables on a phone**: the timetable, who teaches what and homework scrolled sideways.
8. **Silence.** A mistyped admission number in Library or Transport did nothing and said nothing.

## Faults found on the way

| Fault | Effect | Now |
|---|---|---|
| Score sheet called a browser-only function on the server | The page crashed for everybody | `plain-name.ts` is shared by both sides |
| A teacher chosen for one exact class was not in their own access list | Home asked for scores, the sheet said "This page isn't here" | `getTeacherScope` includes them |
| Sign-up set the school's cookie last, which wiped the refreshed session | A head who had just made a school was sent back to the sign-in page | `/go` sets it first |
| Usernames are one list for the platform, and every school starts at `STF0001` | The second school to add a teacher got "That didn't go through"; the same for `ADM0001` and a parent with children in two schools | `freeUsername` adds the school's name when the short one is taken |
| A school joining after Term 1 stood on Term 1 | Home said "Term 1 opens by itself on 8 Sep" in December, and nothing could be recorded | Terms already over are put away; Home counts down to the next |
| Fee amounts waited for the term to open | Setup asked for fees, then refused them | Amounts can be set before the term starts |
| The first visit on a device reloaded the page when the offline helper started | Anything already typed was lost | Only a real update reloads |
| The person who posted a notice was shown it as news | An extra pop-up to close | Counted as read |
| Every copy of a book could be out and it could still be lent; a child could be put on the same bus twice | Wrong counts | Refused, with the reason |

## The rules now followed

- **One job for each screen.** A long page is a short list of rows, each opening its own screen.
- **The first thing on the page is the thing people came for.** Settings, history and rare
  actions are folded below it, with a line saying what is inside.
- **Home answers "what needs me?"** and is empty when nothing does.
- **A new school sees one next step**, with the reason for it, and comes back to Home after.
- **Every empty page says what goes there and has the button that starts it.**
- **Every save says what happened. Every refusal says why and what to do.**
- **A table becomes a list on a phone.** Nothing scrolls sideways.
- **44 px targets on a phone.** No icon without a word.
- **The same words everywhere**: Scores, Report cards, Who teaches what, Term dates.

## What changed

- **Home**: the photo is fixed behind; the page slides over it and it fades. The same for all roles.
- **Search** in the top bar (Ctrl K): people, pages and jobs, limited to what the person may open.
- **Setup**: seven steps, one at a time, usual dates and classes already filled in.
- **Settings**: an index; each subject has its own address (`/settings?s=classes`).
- **Scores**: one line for each class; on a phone one test at a time. Missing scores by class with Remind.
- **Fee amounts**: one fee, all classes, one Save.
- **Child, parent and staff pages**: who they are and how to reach them first, the rest folded.
- **Timetable**: a day list on a phone, with the subject sheet at the bottom.
- **Who teaches what**: a class at a time on a phone, saves by itself.
- **Announcements**: three buttons: message parents, post a notice, add an event.
- **Library and Transport**: type the child's name instead of an admission number.
- **Help**: titles first, steps open in place.

## Before and after (phone, admin)

`Height` is in screens. `Controls` counts links, buttons and boxes that are shown.

| Screen | Height before | after | Controls before | after |
|---|---|---|---|---|
| Home | 4.0 | 2 | 37 | 20 |
| Scores | 7.6 | 1.7 | 95 | 19 |
| School settings | 2.4 | 1.7 | 375 | 17 |
| The school day | 5.7 | 1.5 | 91 | 74 |
| Fee amounts | 3.0 | 1.8 | 51 | 24 |
| One homework | 7.7 | 4.8 |  |  |
| Who teaches what | 2.6 | 1.4 | 122 | 89 |
| How to do things | 39.1 | 8.7 |  |  |
| Your plan | 6.2 | 5.8 |  |  |

A long page is not a fault by itself: homework lists every child so they can be ticked.

## Left as it is

- Report cards, bills and receipts on paper: same layout.
- Analytics still has small print (chart labels).
- The desktop grid for who teaches what, which is faster with a mouse.
