# State images — prompt sheet

Small pictures for states, responses and successes: empty screens, toasts,
error pages. One quiet 3D object per state, mostly white ceramic with one part
in wine. Each has a light and a dark render.

- Files: `public/spot/state-<name>.webp` and `state-<name>-dark.webp`, 720×480.
- Generate at 3:2, at least 1200×800, PNG; convert to 720×480 WebP (q≈82).
- In code: `<StateArt name="…" />`, `<Empty state="…" />`, or
  `withFlash(path, text, { art: "…" })` for a toast. The picture blends into
  the surface it sits on (multiply in light mode, lighten in dark mode); on a
  coloured surface put it on a `bg-card` tile.

## Style (the whole prompt minus the first sentence)

> [SUBJECT]. A single minimal 3D object rendered like a premium product
> photograph, centred on a seamless pure white studio background. Soft rounded
> geometry with generous fillets on every edge, simplified forms, no small
> details. Matte soft-touch materials in white and very light warm grey
> ceramic, with exactly one part in deep wine (#5E1D3E) matte finish. Soft
> diffused overhead studio light, gentle shading, a soft contact shadow
> directly beneath. Three-quarter view from slightly above. The object fills
> about 45% of the frame height with generous empty space on all sides. No
> text, letters, numbers, logos, icons, patterns, people, props or other
> colours. Landscape 3:2, 1200×800.

Dark render: same prompt with **"seamless near-black (#1B171C) studio
background"**. Use the first good image as a reference for the rest.

## The set

| Name | Subject (wine part) | Used for |
|---|---|---|
| `sent` | Paper aeroplane tilted up (one wing) | Message / SMS sent |
| `topup-done` | Money box, coin in the slot (coin) | Top-up successful |
| `balance-low` | Battery on its side, thin sliver of charge (sliver) | SMS balance low |
| `waiting` | Three envelopes and a small clock (clock) | Messages waiting for balance |
| `payment-failed` | Phone face down, coin on its edge (coin) | Payment didn't go through |
| `empty-inbox` | Empty open tray (inside) | Nothing sent / no requests |
| `reach-free` | Speech bubble (dot on the tail) | Reach parents free (Telegram, app) |
| `saved` | Seal stamp beside a ring impression (ring) | Saved / done — default success toast |
| `error` | Three toppled books (one cover) | Something went wrong — default error toast |
| `not-found` | Doorway, door half open (door) | Page not found |
| `no-access` | Closed padlock (shackle) | No access |
| `working` | Hourglass, sand halfway (sand) | Processing |
| `archived` | Box with lid closed (band) | Archives / term closed |
| `welcome` | Easel with a blank pinned sheet (pin) | First-time setup |
| `paid` | Two puzzle pieces fitted (one piece) | Payment received / nobody owes |
| `maintenance` | Wrench against a bell (bell) | Maintenance |
