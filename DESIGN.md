---
name: "ByteLoop Manager"
description: "A staff workspace for tracking projects, deadlines and daily requests."
colors:
  brand: "#3757ed"
  active: "#2849d3"
  brand-light: "#e9eeff"
  focus: "#8194fb"
  nav-current: "#2d4fe5"
  nav-selected: "#e6ecff"
  progress: "#4d6df6"
  today: "#4265f6"
  danger: "#bd3441"
  late: "#e9545a"
  blue-tone: "#2c53d4"
  blue-tint: "#e8efff"
  blue-data: "#4769fb"
  purple-tone: "#7243bd"
  purple-tint: "#f1ecff"
  purple-data: "#9260eb"
  green-tone: "#107452"
  green-tint: "#e4f7ef"
  green-data: "#0ba887"
  amber-tone: "#975100"
  amber-tint: "#fff2dc"
  amber-data: "#ed901f"
  red-tone: "#ac354b"
  red-tint: "#ffeaed"
  gray-tone: "#536079"
  gray-tint: "#eef1f6"
  surface: "#ffffff"
  wash: "#f7f9fc"
  ink: "#182033"
  text: "#3f495e"
  muted: "#667187"
  line: "#e3e7ee"
  rule: "#edf0f5"
  field: "#d5dbe6"
  hover: "#f0f3f9"
  row-hover: "#f8faff"
  track: "#ebeff5"
  point: "#8fa2bd"
  connector: "#ccd6e5"
typography:
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.8125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.037em"
  figure:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.13
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.026em"
  subtitle:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.018em"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  action:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 550
    lineHeight: 1.5
    letterSpacing: "-0.01em"
  item:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 550
    lineHeight: 1.5
    letterSpacing: "-0.015em"
  detail:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.78125rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.01em"
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.5
  status:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "-0.01em"
rounded:
  counter: "6px"
  control: "8px"
  mark: "10px"
  panel-mobile: "12px"
  panel: "14px"
  dialog: "16px"
  status: "20px"
  circle: "50%"
spacing:
  text-stack: "3px"
  label-gap: "6px"
  button-gap: "8px"
  action-gap: "10px"
  subject-gap: "12px"
  field-gap: "18px"
  panel-gap: "22px"
  edge: "24px"
  gutter: "36px"
components:
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    typography: "{typography.action}"
    padding: "0 15px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.active}"
  button-destructive:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    typography: "{typography.action}"
    padding: "0 15px"
    height: "40px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    typography: "{typography.action}"
    padding: "0 15px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  button-icon:
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    width: "36px"
    height: "36px"
  button-icon-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  button-link:
    textColor: "{colors.active}"
    typography: "{typography.label}"
    height: "34px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    typography: "{typography.body}"
    padding: "10px 12px"
  navigation-current:
    backgroundColor: "{colors.nav-selected}"
    textColor: "{colors.nav-current}"
    rounded: "{rounded.control}"
    padding: "0 13px"
    height: "42px"
  status-green:
    backgroundColor: "{colors.green-tint}"
    textColor: "{colors.green-tone}"
    rounded: "{rounded.status}"
    typography: "{typography.status}"
    padding: "3px 9px"
  status-blue:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.blue-tone}"
    rounded: "{rounded.status}"
    typography: "{typography.status}"
    padding: "3px 9px"
  status-purple:
    backgroundColor: "{colors.purple-tint}"
    textColor: "{colors.purple-tone}"
    rounded: "{rounded.status}"
    typography: "{typography.status}"
    padding: "3px 9px"
  status-amber:
    backgroundColor: "{colors.amber-tint}"
    textColor: "{colors.amber-tone}"
    rounded: "{rounded.status}"
    typography: "{typography.status}"
    padding: "3px 9px"
  status-red:
    backgroundColor: "{colors.red-tint}"
    textColor: "{colors.red-tone}"
    rounded: "{rounded.status}"
    typography: "{typography.status}"
    padding: "3px 9px"
  status-gray:
    backgroundColor: "{colors.gray-tint}"
    textColor: "{colors.gray-tone}"
    rounded: "{rounded.status}"
    typography: "{typography.status}"
    padding: "3px 9px"
  metric:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "19px 21px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
  project-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    padding: "0 24px"
    height: "68px"
  project-row-hover:
    backgroundColor: "{colors.row-hover}"
  milestone:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    padding: "0 24px"
    height: "70px"
  milestone-hover:
    backgroundColor: "{colors.row-hover}"
  sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    width: "508px"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
---

# ByteLoop Manager design system

## Overview

**Creative North Star** “Project wayfinding”

Staff can recognize a project by its mark in the list, read its name below a milestone and open the same record from the detail sheet. Each step keeps the project in view.

White work surfaces, a pale navigation rail and compact Inter type make long lists easy to scan. Cobalt draws attention to the next action. A date or status always has a text label, even when a colored marker also signals urgency.

**Key Characteristics**

- Compact rows with aligned dates and tabular figures.
- Distinct project marks and circular initials for people.
- Connected milestones with the project name beneath each task.

## Colors

### Primary

Cobalt fills creation and save buttons. Deep cobalt marks links, today’s date and pressed primary buttons. The current navigation item pairs a blue label with a pale blue background. Use the lighter progress blue for the completed length of a bar.

### Secondary

For a status pill, use the dark tone for text, the tint for the background and the data color for the dot. Rose and slate use the text tone for their dots.

| Color | Example states |
| --- | --- |
| Teal | On track, Paid, Resolved |
| Violet | In review, In progress, Scheduled |
| Amber | At risk, Waiting, Paused |
| Rose | Overdue, Payment failed |
| Slate | Closed, Draft |
| Blue | Open, New |

Use urgent red for overdue text and destructive actions. Metric icons and sparklines share a category color. An arrow beside the count shows the direction of change.

**The Status Rule.** Pair each colored state with its meaning in words. A red point on the timeline comes with an Overdue label.

### Neutral

Ink identifies headings and record names. Slate text carries row details and controls. Secondary text carries dates, clients and descriptions. The pale rail distinguishes navigation from the white workspace. The row divider is lighter than the panel outline.

## Typography

Use Inter with system UI and sans-serif fallbacks. Tabular numerals keep dates, counts and percentages aligned. The app loads four static weights (400, 500, 600 and 700). The declared intermediate weight (550) resolves to the semibold face.

| Role | Desktop size and weight | Use |
| --- | --- | --- |
| Metric total | 30px, 600 | Count, with the change on its baseline |
| Page heading | 29px, 600 | Page name or greeting |
| Section heading | 17px, 600 | List and dialog titles |
| Subheading | 15px, 600 | Groups in a detail sheet |
| Body and controls | 14px, 400–550 | Records, fields and actions |
| Form label | 13px, 500 | Field names |
| Supporting detail | 12.5px, 400 | Second line of a record |
| State label | 12px, 500 | Status and relative date |

Use tighter tracking on larger headings. Keep line height compact for headings (1.3) and roomier for prose (1.65).

## Layout

On a desktop, the sticky rail (232px) sits beside a header (68px high) and a centered workspace (1540px maximum width). Align header and page content to a common gutter (36px). Align panel titles and rows to a common inset (24px).

The overview pairs a wide list with a narrower column (1.85fr to 1fr, 326px minimum on the right) across a 22px gap. Above them, two to four equal metric buttons reflect the current role. List rows start at 68px tall. The row and control heights in the tokens are minimums where content can grow.

| Viewport | Adjustment |
| --- | --- |
| 1550px and up | Widen the rail to 254px, the gutter to 48px and rows to 74px. |
| Up to 1330px | Use a 212px rail, 28px gutters and 20px panel insets. |
| 1001–1160px | Use a 194px rail and 20px gutters. Tighten the overview’s project column gaps to 8px to retain a 55px due date column. |
| Up to 1000px | Open navigation in a sheet and stack the work lists. |
| Up to 760px | Use two metric columns, a 59px header, an icon for search and 16px form text. |
| Up to 575px | Use 16px gutters. Move progress and due date below the project and status. Hide the column header. Place the two Finance creation buttons side by side beneath the greeting. |
| Up to 395px | Reduce gutters to 12px and panel insets to 13px. |

## Elevation & Depth

Panels stay flat. Hover changes the fill and sometimes the border. A translucent navy backdrop (32% opacity) separates a white dialog from the workspace. The sticky sheet header has a bottom border.

**The Depth Rule.** Separate adjacent lists with fine borders. Dim the workspace only when a dialog takes focus.

## Shapes

Use softly rounded panels (14px, reducing to 12px on mobile), smaller corners on fields and buttons (8px), and rounded squares for project marks (36px with 10px corners). Circular initials identify people. Status pills enclose a 6px dot and a short label.

## Components

### Actions and fields

Primary and secondary buttons share a 40px minimum height and 15px horizontal padding. The page’s standalone New action expands to 41px with 17px padding on desktop. Secondary buttons use a white fill and an outline. Icon buttons use a 36px square. View all uses a text link with a hover underline.

Pair visible labels with white, outlined fields. Darken the field border on hover. Standard keyboard focus uses a 3px blue outline with a 2px offset. Inset the outline on clipped rows. Search fields use a cobalt border on the containing element.

### Navigation

Pair each page name with a line icon (19px). Keep the current item highlighted as the pointer moves away. The mobile menu retains the page groups and account switcher.

### Metrics and records

Each metric opens its filtered list. Pair the count with a small line chart and a fading fill. Keep the project name and type beside the project mark. Use a thin progress track (6px tall, up to 96px wide). Make the whole record row clickable.

### Timeline and dialogs

Connect the centers of the milestone rings (14px) with a dashed vertical line. Stop at the final ring. Fill the center (6px) for today and overdue milestones. Each entry opens a detail sheet with a link to its project.

Right sheets fill the viewport height and cap their width at 508px. They enter from the right over 220ms. Centered search and account dialogs use a 490px maximum width and 16px corners. Closing a dialog returns focus to its trigger when it remains available.

## Do's and Don'ts

### Do

- Do repeat a project’s mark and title when linking back to it.
- Do show the numeric percentage next to a progress bar.
- Do keep the demo data label in the header at narrow widths.

### Don't

- Don't rely on marker color alone to convey urgency.
- Don't add shadows to distinguish lists, cards or sheets.
- Don't animate controls or sheets when the user requests reduced motion.
