# Macro Tracker

Tracks calories, protein, carbs and fat against daily goals. Plain HTML/CSS/JS, no build step, data stored in the browser (localStorage).

## Run

```
py -m http.server 8000
```

Then open http://localhost:8000. (Opening `index.html` directly won't work because the scripts are ES modules.)

## Releasing changes

Bump the `?v=` number in `index.html` and in the imports at the top of `js/app.js` before pushing. Browsers cache files for a few minutes, and without a new number they can mix a new page with an old script.

## Adding food

- **Search** – USDA FoodData Central.
  - *Generic foods* are USDA lab-analyzed (Foundation / SR Legacy) and survey foods (FNDDS, incl. cooked dishes). Most trustworthy for whole foods.
  - *Branded products* are nutrition labels submitted by manufacturers.
  - Uses the shared `DEMO_KEY` by default (~10 searches/hour). Get a free key at https://fdc.nal.usda.gov/api-key-signup and paste it in Goals → Food database.
- **Barcode** – scan with the camera or type the number. Looks up Open Food Facts first (crowdsourced from labels – tap the label photo to double-check), then USDA branded products.
- **My foods** – foods you saved and recently logged, for one-tap re-adding.
- **Manual** – type values for one serving.

Tap a logged entry to change its amount, move it to another meal, or delete it.

## Using it on a phone

Camera access requires HTTPS (or localhost). The easiest option is to host the folder on GitHub Pages or Netlify, open it on the phone and use "Add to Home Screen". Data lives in that browser only, so use Goals → Backup to export/import.
