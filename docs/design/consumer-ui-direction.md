# Consumer UI direction: "The Rack"

Subject: Style Studio is a private digital wardrobe. Its primary job is to answer "what do I wear today?" in one glance and make the closet quick to keep honest. The audience is an everyday phone user, not a stylist.

## Idea

A tailor's rail. Garments are fabric swatches hung and layered on a rail, not tiles in a dashboard. The one memorable moment is **the Rack** on Today: the day's outfit is a stack of overlapping garment cards (layer, top, bottom, shoes) that tilt toward the finger or pointer, lift when touched, and re-hang with a short stacking motion when you ask for another combination. Everything around it stays quiet.

## Tokens

Colour (materials, not mood):

| Token | Light | Dark | Material |
|---|---|---|---|
| `--chalk` (page) | `#EEF0F1` | `#10151F` | cool tailor's chalk / ink-dark denim |
| `--selvedge` (ink, primary) | `#1B2744` | `#E9ECF2` | raw selvedge denim |
| `--chambray` (surface 2) | `#D9DFE8` | `#222C42` | washed chambray |
| `--brass` (action fill) | `#B8893A` | `#D9A957` | button brass, always with `--selvedge`-dark text |
| `--basting` (alerts, stitch) | `#A8341F` | `#F08A73` | red basting thread |
| `--moss` (confirmed) | `#2F6B4F` | `#7CCBA3` | loden wool |

Type (system stacks only: no font download, no third-party request, works offline):
- Display: `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`, tight tracking, used for page titles and look names.
- Text: `system-ui` family, 15px base on phones, 1.5 line height, sentence case. No tracked all-caps labels.

Surface: a faint woven texture (`repeating-linear-gradient` threads at 2px) on swatches; a dashed stitch line marks "needs your attention" (review, unsaved) so status is never colour alone; every status also has an icon and a word.

Radius: three deliberate values by role: 6px (swatch edges, like cut cloth), 14px (controls), 999px (chips). Not one radius everywhere.

Depth: swatches stack with `translateZ` + perspective on the Rack only; elsewhere flat with a single contact shadow.

## Layout

```
Phone (390x844)                      Desktop
+------------------------+           +------+-------------------------------+
| Style Studio     [acct]|           | rail | Today                         |
| Thursday, 12°C  Work ▾ |           | nav  | [Rack ........][Context]      |
| +--------------------+ |           |      | [alternatives]                |
| |  layer   (back)    | |           |      | [closet strip]                |
| |   top              | |           +------+-------------------------------+
| |    bottom   (front)| |
| +--------------------+ |
| [Not today] [Save look]|
| Other options  o  o    |
| ------ dock ---------- |
+------------------------+
```

Left aligned text, content column max ~680px on phones/tablets; desktop splits Rack and context.

## Principles

1. One bold element (the Rack); the rest is disciplined cloth-and-ink.
2. Weather is user-entered (no location or weather service: privacy), shown as a temperature chip, not pretended live data.
3. Wear tracking does not exist in the backend, so the UI offers "Save look" and "Not today", not a fake "I wore this".
4. Motion answers an action (re-hang, save stitch, card lift); nothing animates on its own. `prefers-reduced-motion` disables tilt and stacking motion entirely.
5. 44px minimum targets, AA contrast checked by script, keyboard focus ring in `--brass`/`--selvedge` double outline.

## Critique against the frontend-design skill

- First draft used a cream paper + clay accent. That is the listed default; replaced with cool chalk + denim + brass.
- First draft had a tracked all-caps eyebrow on every section. Removed; headings carry their own meaning.
- First draft used one radius and one shadow for every card. Replaced with the role-based radii above and flat-vs-stacked depth.
- A hero with a big number and gradient would have been the SaaS default. Today opens with the actual outfit instead.
- Motion limited to user-triggered events; no entrance fades on sections.
