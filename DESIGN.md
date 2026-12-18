---
name: DataRelay
description: A postal identity for web data delivered to Stellar.
colors:
  paper: "#fff9ea"
  ink: "#191622"
  ultramarine: "#5132e8"
  mail: "#ffcb45"
  lavender: "#ede8ff"
  panel: "#fffdf6"
  rule: "#d3cdbc"
  secondary: "#605a64"
  accepted: "#075e40"
  blocked: "#ad2919"
  white: "#ffffff"
  copy: "#352f3b"
  over-yellow: "#3e1a9c"
  hover: "#3a1dc3"
  calculation: "#4124be"
  perforation: "#807598"
  seal: "#11603d"
  menu-shadow: "#1c14381c"
typography:
  display:
    fontFamily: "Bricolage, Hanken, sans-serif"
    fontSize: "clamp(82px, 8.05vw, 124px)"
    fontWeight: 800
    lineHeight: 0.94
    letterSpacing: "-0.027em"
  headline:
    fontFamily: "Bricolage, Hanken, sans-serif"
    fontSize: "clamp(48px, 5vw, 74px)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.035em"
  lead:
    fontFamily: "Hanken, sans-serif"
    fontSize: "clamp(18px, 1.5vw, 23px)"
    lineHeight: 1.46
    letterSpacing: "-0.013em"
  body:
    fontFamily: "Hanken, sans-serif"
    fontSize: "14px"
    lineHeight: 1.55
  label:
    fontFamily: "Hanken, sans-serif"
    fontSize: "12px"
    fontWeight: 520
  data:
    fontFamily: "Plex, monospace"
    fontSize: "15px"
    fontWeight: 500
  navigation: {fontSize: "16px", fontWeight: 560}
  compact-action: {fontSize: "17px"}
  compact-label: {fontSize: "13px"}
  seal: {fontSize: "11px"}
  seal-small: {fontSize: "10px"}
  wordmark: {fontSize: "31px"}
  wordmark-tablet: {fontSize: "27px"}
  wordmark-mobile: {fontSize: "21px"}
  wordmark-small: {fontSize: "19px"}
  dialog-title: {fontSize: "26px"}
  step: {fontSize: "clamp(24px, 2.1vw, 32px)"}
  order: {fontSize: "clamp(25px, 2.1vw, 34px)"}
  workspace: {fontSize: "clamp(28px, 5vw, 35px)"}
  headline-mobile: {fontSize: "clamp(38px, 8vw, 51px)"}
  display-mobile: {fontSize: "clamp(56px, 15vw, 84px)"}
rounded:
  seal: "6px"
  input: "8px"
  panel: "14px"
  receipt: "18px"
  status: "30px"
  portal: "50px"
  action: "60px"
spacing:
  tight: "8px"
  small: "12px"
  medium: "16px"
  large: "24px"
  section: "clamp(64px, 6vw, 94px)"
components:
  create:
    backgroundColor: "{colors.ultramarine}"
    textColor: "{colors.white}"
    rounded: "{rounded.action}"
    height: "59px"
    padding: "0 26px"
  portal:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.portal}"
    height: "48px"
    padding: "0 22px"
  field:
    textColor: "{colors.ink}"
    rounded: "{rounded.input}"
    height: "43px"
  status:
    textColor: "{colors.accepted}"
    rounded: "{rounded.status}"
    padding: "5px 10px"
  receipt:
    backgroundColor: "{colors.lavender}"
    textColor: "{colors.ink}"
    rounded: "{rounded.receipt}"
---

# Design System: DataRelay

## Overview

**Creative North Star: "A postal service for web data"**

A courier carries one reading from a website to Stellar. Repeat the yellow envelope on the letter, the mailbox and the [mark](src/brand.svg). Keep the [opening scene](src/Landing.tsx) intact, including the courier’s cap, gloves, shoes and postmark. Give evidence more room than artwork in the workspace.

**Key Characteristics:**

- Heavy print lettering with one slanted word.
- A winged envelope with a four-point seal.
- Three illustrations joined by a dotted route.

## Colors

**The Paper Rule.** Keep cream paper through the footer. Use ink for text, ultramarine for actions, yellow for examples and lavender for the receipt. Pair green and brick status colors with text. See [workspace](src/style.css) and [brand](src/brand.css) styles.

## Typography

The CSS aliases Bricolage, Hanken and Plex load Bricolage Grotesque for headings, Hanken Grotesk for copy and IBM Plex Mono for data. Break “Web data, delivered.” after the comma. Preserve source precision and keep units beside amounts.

## Layout

Center the landing frame (87%, up to 1320px). Give copy 52% and the courier 48%. At 840px collapse navigation. At 720px stack the actions above the artwork, the steps vertically and receipt actions below the summary. Workspace rows use a separate 1200px maximum.

## Elevation & Depth

**The Impression Rule.** Press the primary action’s 4px ink edge down to 1px. Keep the guide flat. The postmark lands once. Confine the draggable globe to the receipt stamp. Pause it offscreen and respect reduced motion.

## Shapes

Ink outlines and four-point stars connect the illustrations. Use capsules for landing actions, rounded rectangles for fields and a dashed perforation before receipt actions.

## Components

- **Brand.** Pair the winged letter with DataRelay. The [favicon](src/favicon.svg) omits the wing for clarity. Workspace branding returns home.
- **Actions.** Create oracle opens the builder. Try an example opens it on a public page with a table. The desk offers four examples of different kinds, and freight is one of them. In the copy that opens from disk, Try demo opens Playground. The Stellar postmark opens recorded proof. Preserve visible focus, hover feedback and Escape dismissal.
- **Fields.** Label the source, highlight the focused group and give failed reads a recovery action. Pair every status dot with text.
- **Guide.** Use one third of the [strip](src/route.png) per step. Hide connector arrows on mobile.
- **Receipt.** Read the calculation from the [recorded run](contracts/deployments/settlement.json). Reserve space for the separate Simulated stamp in the offline Playground.
- **Picker.** Tables and lists come first, each with its rows and a Select all that appears only when the whole list fits in one oracle. Other numbers that stand out follow. The full list of every number is one link below, never hidden behind a setting.
- **Sources.** Before the numbers, say how the page was opened and list the data addresses it loads as full-width rows, each with its count of numbers. Selecting a row replaces the address.
- **Evidence.** Show the excerpt first. The picture of the page comes on demand, with the number framed in Ultramarine, and opens at full size.
- **Guard.** A failed reading names its cause in the status: Page changed, Site blocked or No answer. Keep the last accepted value in view. Only a changed page offers Find the number again.

## Do's and Don'ts

### Do:

- **Do** keep all three explanations visible without clicking.
- **Do** identify the currency and environment of each payment.

### Don't:

- **Don't** restore the speed-line D or dark globe backdrop.
- **Don't** present decorative routes or simulations as live activity.
