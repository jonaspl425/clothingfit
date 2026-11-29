# Fit Check

A Chrome extension that tells you how a piece of clothing will fit you. Open a clothing page, click the Fit Check button, and it reads the shop's size chart, compares it with the measurements you saved, and suggests a size.

It only runs when you click the button. Your measurements are saved in Chrome on your own computer and are never sent anywhere.

## Try it in Chrome

1. **Get the files.** On this repo's GitHub page, click the green **Code** button, then **Download ZIP**, and unzip it somewhere you'll keep it (for example your Documents folder).
2. **Load it into Chrome.** Go to `chrome://extensions`, switch on **Developer mode** (top right), click **Load unpacked**, and pick the unzipped `fit-check-extension` folder (the one with `manifest.json` in it).
3. **Save your measurements.** A "My measurements" page opens by itself the first time. Pick inches or centimetres, fill in what you know, and click **Save**. To get back to it later, right-click the Fit Check icon and choose **Options**.
4. **Check a fit.** Open a clothing product page, open its "Size guide" if it has one, then click the Fit Check icon (pin it from the puzzle-piece menu so it stays in the toolbar). You can also press **Alt+Shift+F**.

When you change the code, click the circular arrow on the Fit Check card in `chrome://extensions` to reload it.

## What it does

- Finds size charts in normal HTML tables and in tables built with `role="table"`, with sizes in rows or in columns.
- Understands chest/bust, waist, hips, inseam, shoulders, sleeve, neck and thigh.
- Reads inches or centimetres, ranges like `34-36`, fractions like `35½` or `29 1/2`, and cells like `34-36 in / 86-91 cm`. If a chart doesn't say its unit, it guesses from the numbers.
- Tells body-measurement charts apart from garment-measurement charts ("laid flat", "pit to pit") and allows normal room to move for the second kind. Flat measurements are doubled.
- Spots the size selected on the page (dropdowns, radio buttons, size buttons) and shows how that size fits you, measurement by measurement: good fit, a bit tight, too loose, and so on.
- Suggests the size that fits best, leaning slightly roomier when you're between sizes. You can switch the panel to any other size in the chart.

## Known limits

- **It only reads what's on the page.** Many shops load the size chart only after you click "Size guide", so open it first. Charts shown as pictures, or inside an embedded frame, can't be read.
- **Only tables.** Size charts laid out with plain boxes instead of a table aren't found yet.
- **It's an estimate.** It doesn't know about stretch, cut or how a brand runs, so check reviews too.
- **Length isn't checked** (for example a shirt's body length), because there's no matching body measurement.
- **Tested on sample pages**, not yet on real shops. Real sites will turn up charts it misreads; those make good test cases (see below).
- Chrome doesn't let extensions run on its own pages (`chrome://…`) or the Chrome Web Store.

## How it's built

No build step: plain JavaScript that Chrome loads as is.

| File | What it does |
| --- | --- |
| `manifest.json` | Tells Chrome what the extension is and what it may do (only the tab you click on, and local storage). |
| `src/background.js` | Runs the checker on the current tab when you click the button. |
| `src/sizechart.js` | The brain: reads size tables, converts units, works out the fit and the best size. No browser code, so it can be tested. |
| `src/content.js` | Runs on the page: finds tables and the selected size, and draws the result panel. |
| `src/options.html`, `options.js`, `options.css` | The "My measurements" page. |
| `test/` | Automated checks against sample size-chart pages in `test/fixtures/`. |
| `tools/make-icons.js` | Draws the toolbar icons. |

## Running the tests (optional)

You need [Node.js](https://nodejs.org) installed. In a terminal, inside this folder:

```
npm install
npm test
```

To add a case from a real shop, save the size chart's HTML as a new file in `test/fixtures/` and add a check for it in `test/run-tests.js`.
