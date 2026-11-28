import {
    state, MACROS, replaceState, dateKey, addDays,
    getEntries, addEntry, updateEntry, deleteEntry, copyDay, sumEntries, getRecentFoods,
    isFoodSaved, saveFood, removeSavedFood, setGoals, setApiKey
} from "./storage.js?v=3";
import { searchUsda, lookupBarcode } from "./foodApi.js?v=3";
import { startScan, stopScan, isScanning } from "./scanner.js?v=3";

const RING_CIRCUMFERENCE = 2 * Math.PI * 52;
const RING_SEGMENT_GAP = 2;
const MEAL_NAMES = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snacks: "Snacks" };
const RECENT_FOODS_LIMIT = 15;

let currentDate = new Date();
let historyDays = 7;
let searchType = "generic";
let currentMeal = "breakfast";
let detailFood = null;
let editingEntry = null;

const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);

// ---------- Formatting ----------

function fmt(value) {
    return Math.round(value).toLocaleString();
}

function macroLine(item) {
    return `<span class="macro-p">P ${fmt(item.protein)}</span> · <span class="macro-c">C ${fmt(item.carbs)}</span> · <span class="macro-f">F ${fmt(item.fat)}</span>`;
}

function amountText(food, amount) {
    if (food.basis === "100g") {
        return `${fmt(amount)} g`;
    }
    return amount === 1 ? "1 serving" : `${amount} servings`;
}

function basisText(food) {
    return food.basis === "100g" ? "per 100 g" : "per serving";
}

function dayLabel(date) {
    const key = dateKey(date);
    if (key === dateKey(new Date())) {
        return "Today";
    }
    if (key === dateKey(addDays(new Date(), -1))) {
        return "Yesterday";
    }
    return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}

function computeMacros(food, amount) {
    const factor = food.basis === "100g" ? amount / 100 : amount;
    return {
        calories: food.calories * factor,
        protein: food.protein * factor,
        carbs: food.carbs * factor,
        fat: food.fat * factor
    };
}

function flashButton(button, text) {
    const original = button.textContent;
    button.textContent = text;
    setTimeout(() => button.textContent = original, 1500);
}

// ---------- Navigation ----------

function showView(name) {
    $$(".tab").forEach(tab => tab.classList.toggle("active", tab.dataset.view === name));
    $$(".view").forEach(view => view.classList.toggle("active", view.id === `view-${name}`));

    if (name === "today") renderToday();
    if (name === "history") renderHistory();
    if (name === "goals") renderGoals();
}

$$(".tab").forEach(tab => tab.addEventListener("click", () => showView(tab.dataset.view)));

// ---------- Today ----------

function renderToday() {
    const key = dateKey(currentDate);
    const entries = getEntries(key);
    const total = sumEntries(entries);

    $("#date-label").textContent = dayLabel(currentDate);

    for (const card of $$(".ring-card")) {
        const macro = card.dataset.key;
        const unit = card.dataset.unit;
        const goal = state.goals[macro];
        const value = total[macro];
        const ratio = goal > 0 ? value / goal : 0;
        const remaining = goal - value;

        if (macro === "calories") {
            renderCalorieSegments(card, total, ratio);
        } else {
            const fill = card.querySelector(".ring-fill");
            fill.style.strokeDasharray = RING_CIRCUMFERENCE;
            fill.style.strokeDashoffset = RING_CIRCUMFERENCE * (1 - Math.min(ratio, 1));
        }

        card.querySelector(".ring-percent").textContent = `${Math.round(ratio * 100)}%`;
        card.querySelector(".ring-value").textContent = `${fmt(value)} / ${fmt(goal)} ${unit}`;
        card.querySelector(".ring-left").textContent = remaining >= 0 ? `${fmt(remaining)} ${unit} left` : `${fmt(-remaining)} ${unit} over`;
        card.classList.toggle("over", card.dataset.warnOver === "true" && remaining < 0);
    }

    for (const card of $$(".meal-card")) {
        const meal = card.dataset.meal;
        const mealEntries = entries.filter(e => e.meal === meal);
        const list = card.querySelector(".entries");
        list.innerHTML = "";

        for (const entry of mealEntries) {
            const item = document.createElement("li");
            item.className = "entry";
            item.innerHTML = `
                <div class="entry-main">
                    <div class="entry-name">${escapeHtml(entry.food.name)}</div>
                    <div class="entry-sub">${amountText(entry.food, entry.amount)} · ${macroLine(entry)}</div>
                </div>
                <div class="entry-kcal">${fmt(entry.calories)} kcal</div>`;
            item.addEventListener("click", () => openDetail(entry.food, entry));
            list.appendChild(item);
        }

        const mealTotal = sumEntries(mealEntries);
        card.querySelector(".meal-total").textContent = mealEntries.length > 0 ? `${fmt(mealTotal.calories)} kcal` : "";
    }

    const previousKey = dateKey(addDays(currentDate, -1));
    $("#copy-previous").classList.toggle("hidden", entries.length > 0 || getEntries(previousKey).length === 0);
}

// The filled part of the calorie ring is split by calories from protein (4/g), carbs (4/g) and fat (9/g)
function renderCalorieSegments(card, total, ratio) {
    const filled = RING_CIRCUMFERENCE * Math.min(ratio, 1);
    const parts = { protein: total.protein * 4, carbs: total.carbs * 4, fat: total.fat * 9 };
    const sum = parts.protein + parts.carbs + parts.fat;

    let start = 0;
    for (const macro of ["protein", "carbs", "fat"]) {
        const length = sum > 0 ? filled * parts[macro] / sum : 0;
        const segment = card.querySelector(`.ring-seg.${macro}`);
        segment.style.strokeDasharray = `${Math.max(length - RING_SEGMENT_GAP, 0)} ${RING_CIRCUMFERENCE}`;
        segment.style.strokeDashoffset = -start;
        start += length;
    }

    const share = macro => sum > 0 ? Math.round(parts[macro] / sum * 100) : 0;
    card.querySelector(".ring").title = `Calories from protein ${share("protein")}% · carbs ${share("carbs")}% · fat ${share("fat")}%`;
}

$("#prev-day").addEventListener("click", () => {
    currentDate = addDays(currentDate, -1);
    renderToday();
});

$("#next-day").addEventListener("click", () => {
    currentDate = addDays(currentDate, 1);
    renderToday();
});

$("#date-label").addEventListener("click", () => {
    currentDate = new Date();
    renderToday();
});

$("#copy-previous").addEventListener("click", () => {
    copyDay(dateKey(addDays(currentDate, -1)), dateKey(currentDate));
    renderToday();
});

$$(".add-food").forEach(button => {
    button.addEventListener("click", () => openAddDialog(button.closest(".meal-card").dataset.meal));
});

// ---------- History ----------

function renderHistory() {
    const goals = state.goals;
    const list = $("#history-list");
    list.innerHTML = "";

    const loggedTotals = [];
    let proteinHits = 0;
    let calorieHits = 0;

    for (let i = 0; i < historyDays; i++) {
        const date = addDays(new Date(), -i);
        const entries = getEntries(dateKey(date));
        const total = sumEntries(entries);
        const logged = entries.length > 0;

        if (logged) {
            loggedTotals.push(total);
            if (total.protein >= goals.protein) proteinHits++;
            if (Math.abs(total.calories - goals.calories) <= goals.calories * 0.1) calorieHits++;
        }

        const row = document.createElement("li");
        row.className = "history-row" + (logged ? "" : " empty");
        row.title = logged
            ? `${fmt(total.calories)} kcal · Protein ${fmt(total.protein)} g · Carbs ${fmt(total.carbs)} g · Fat ${fmt(total.fat)} g`
            : "Nothing logged";
        row.innerHTML = `
            <div class="history-date">
                ${i === 0 ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" })}
                <small>${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small>
            </div>
            ${historyBar(total)}
            <div class="history-nums">
                <strong>${logged ? fmt(total.calories) + " kcal" : "—"}</strong>
                ${logged ? `<span>${macroLine(total)}</span>` : ""}
            </div>`;
        row.addEventListener("click", () => {
            currentDate = date;
            showView("today");
        });
        list.appendChild(row);
    }

    for (const macro of MACROS) {
        const unit = macro === "calories" ? " kcal" : " g";
        if (loggedTotals.length === 0) {
            $(`#avg-${macro}`).textContent = "-";
            $(`#avg-${macro}-sub`).textContent = "";
            continue;
        }
        const average = loggedTotals.reduce((sum, t) => sum + t[macro], 0) / loggedTotals.length;
        const goal = goals[macro];
        $(`#avg-${macro}`).textContent = fmt(average) + unit;
        $(`#avg-${macro}-sub`).textContent = goal > 0 ? `${Math.round(average / goal * 100)}% of goal` : "";
    }

    const logged = loggedTotals.length;
    $("#history-summary").textContent = logged === 0
        ? "No meals logged in this period yet."
        : `Logged ${logged} of ${historyDays} days · protein goal hit on ${proteinHits} · calories within 10% of goal on ${calorieHits}.`;
}

// Bar segments are the calories from protein (4/g), carbs (4/g) and fat (9/g). The goal sits at 80% of the track
// so overshooting stays visible; if a day is far over, everything shrinks to fit.
function historyBar(total) {
    const goal = state.goals.calories;
    const parts = { protein: total.protein * 4, carbs: total.carbs * 4, fat: total.fat * 9 };
    const sum = parts.protein + parts.carbs + parts.fat;
    if (goal <= 0) {
        return `<div class="history-bar"></div>`;
    }

    let scale = 80 / goal;
    if (sum * scale > 100) {
        scale = 100 / sum;
    }

    let segments = "";
    for (const macro of ["protein", "carbs", "fat"]) {
        if (parts[macro] > 0) {
            segments += `<div class="seg ${macro}" style="width: ${parts[macro] * scale}%"></div>`;
        }
    }
    return `<div class="history-bar">${segments}<div class="goal" style="left: ${goal * scale}%"></div></div>`;
}

$$("#history-range button").forEach(button => {
    button.addEventListener("click", () => {
        $$("#history-range button").forEach(b => b.classList.toggle("active", b === button));
        historyDays = Number(button.dataset.days);
        renderHistory();
    });
});

// ---------- Goals & settings ----------

const goalsForm = $("#goals-form");
const apiForm = $("#api-form");

function renderGoals() {
    for (const macro of MACROS) {
        goalsForm.elements[macro].value = state.goals[macro];
    }
    apiForm.elements.apiKey.value = state.apiKey;
    updateMacroCheck();
}

function updateMacroCheck() {
    const calories = Number(goalsForm.elements.calories.value);
    const fromMacros = Number(goalsForm.elements.protein.value) * 4
        + Number(goalsForm.elements.carbs.value) * 4
        + Number(goalsForm.elements.fat.value) * 9;
    const diff = fromMacros - calories;
    const check = $("#macro-check");

    let text = `Your macro goals add up to ${fmt(fromMacros)} kcal`;
    if (Math.abs(diff) < 1) {
        text += ", matching your calorie goal.";
    } else {
        text += ` (${fmt(Math.abs(diff))} ${diff > 0 ? "over" : "under"} your calorie goal).`;
    }
    check.textContent = text + " Protein and carbs are 4 kcal/g, fat is 9 kcal/g.";
    check.classList.toggle("warn", calories > 0 && Math.abs(diff) > calories * 0.1);
}

goalsForm.addEventListener("input", updateMacroCheck);

goalsForm.addEventListener("submit", event => {
    event.preventDefault();
    const goals = {};
    for (const macro of MACROS) {
        goals[macro] = Number(goalsForm.elements[macro].value);
    }
    setGoals(goals);
    flashButton(goalsForm.querySelector("button"), "Saved ✓");
});

apiForm.addEventListener("submit", event => {
    event.preventDefault();
    setApiKey(apiForm.elements.apiKey.value.trim());
    flashButton(apiForm.querySelector("button"), "Saved ✓");
});

$("#export-data").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `diet-tracker-backup-${dateKey(new Date())}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
});

$("#import-data").addEventListener("change", async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) {
        return;
    }
    try {
        const data = JSON.parse(await file.text());
        if (!data.goals || !data.days) {
            throw new Error("Not a Macro Tracker backup.");
        }
        if (confirm("Replace all current data with this backup?")) {
            replaceState(data);
            renderGoals();
        }
    } catch (error) {
        alert(`Could not import: ${error.message}`);
    }
});

// ---------- Food dialog ----------

const dialog = $("#food-dialog");
const video = $("#scan-video");

function openAddDialog(meal) {
    currentMeal = meal;
    editingEntry = null;
    $("#dialog-title").textContent = `Add to ${MEAL_NAMES[meal]}`;
    showPickStep();
    renderMyFoods();
    dialog.showModal();
}

function showPickStep() {
    $("#pick-step").classList.remove("hidden");
    $("#detail-step").classList.add("hidden");
}

function closeDialog() {
    dialog.close();
}

dialog.addEventListener("close", () => {
    stopScan(video);
    $("#start-scan").textContent = "Start camera";
});

$("#close-dialog").addEventListener("click", closeDialog);

$$("#source-tabs button").forEach(button => {
    button.addEventListener("click", () => {
        const pane = button.dataset.pane;
        $$("#source-tabs button").forEach(b => b.classList.toggle("active", b === button));
        $$("#pick-step .pane").forEach(p => p.classList.toggle("active", p.dataset.pane === pane));
        if (pane !== "scan") {
            stopScan(video);
            $("#start-scan").textContent = "Start camera";
        }
    });
});

function resultItem(food, onClick, onRemove) {
    const item = document.createElement("li");
    item.className = "result";
    const brand = food.brand ? `${escapeHtml(food.brand)} · ` : "";
    item.innerHTML = `
        <div class="result-main">
            <div class="result-name">${escapeHtml(food.name)}</div>
            <div class="result-sub"><span class="badge">${escapeHtml(food.sourceDetail || food.source)}</span>${brand}${fmt(food.calories)} kcal · ${macroLine(food)} ${basisText(food)}</div>
        </div>`;
    item.addEventListener("click", onClick);

    if (onRemove) {
        const remove = document.createElement("button");
        remove.className = "result-remove";
        remove.title = "Remove from My foods";
        remove.textContent = "×";
        remove.addEventListener("click", event => {
            event.stopPropagation();
            onRemove();
        });
        item.appendChild(remove);
    }
    return item;
}

// Search

const searchForm = $("#search-form");
const searchStatus = $("#search-status");
const searchResults = $("#search-results");

async function runSearch() {
    const query = searchForm.elements.query.value.trim();
    if (!query) {
        return;
    }
    searchStatus.className = "status";
    searchStatus.textContent = "Searching…";
    searchResults.innerHTML = "";

    try {
        const foods = await searchUsda(query, searchType, state.apiKey);
        searchStatus.textContent = foods.length > 0 ? `${foods.length} results from USDA FoodData Central` : "No results. Try fewer or different words.";
        for (const food of foods) {
            searchResults.appendChild(resultItem(food, () => openDetail(food)));
        }
    } catch (error) {
        searchStatus.className = "status error";
        searchStatus.textContent = error.message;
    }
}

searchForm.addEventListener("submit", event => {
    event.preventDefault();
    runSearch();
});

$$("#search-type button").forEach(button => {
    button.addEventListener("click", () => {
        $$("#search-type button").forEach(b => b.classList.toggle("active", b === button));
        searchType = button.dataset.type;
        runSearch();
    });
});

// Barcode

const barcodeForm = $("#barcode-form");
const scanStatus = $("#scan-status");

async function runBarcodeLookup(code) {
    scanStatus.className = "status";
    scanStatus.textContent = `Looking up ${code}…`;
    try {
        const food = await lookupBarcode(code, state.apiKey);
        if (food) {
            scanStatus.textContent = "";
            openDetail(food);
        } else {
            scanStatus.textContent = `No product found for ${code}. Try Search or enter it manually.`;
        }
    } catch (error) {
        scanStatus.className = "status error";
        scanStatus.textContent = error.message;
    }
}

$("#start-scan").addEventListener("click", async () => {
    const button = $("#start-scan");
    if (isScanning()) {
        stopScan(video);
        button.textContent = "Start camera";
        return;
    }
    scanStatus.className = "status";
    scanStatus.textContent = "Starting camera…";
    try {
        await startScan(video, code => {
            button.textContent = "Start camera";
            barcodeForm.elements.code.value = code;
            runBarcodeLookup(code);
        });
        button.textContent = "Stop camera";
        scanStatus.textContent = "Point the camera at a barcode.";
    } catch (error) {
        scanStatus.className = "status error";
        scanStatus.textContent = `Camera unavailable: ${error.message}`;
    }
});

barcodeForm.addEventListener("submit", event => {
    event.preventDefault();
    runBarcodeLookup(barcodeForm.elements.code.value.trim());
});

// My foods

function renderMyFoods() {
    const saved = $("#saved-foods");
    saved.innerHTML = "";
    for (const food of state.savedFoods) {
        saved.appendChild(resultItem(food, () => openDetail(food), () => {
            removeSavedFood(food);
            renderMyFoods();
        }));
    }
    if (state.savedFoods.length === 0) {
        saved.innerHTML = `<li class="empty-note">Tick "Save to My foods" when adding a food to keep it here.</li>`;
    }

    const recent = $("#recent-foods");
    recent.innerHTML = "";
    const recentFoods = getRecentFoods(RECENT_FOODS_LIMIT);
    for (const item of recentFoods) {
        recent.appendChild(resultItem(item.food, () => openDetail(item.food, null, item.amount)));
    }
    if (recentFoods.length === 0) {
        recent.innerHTML = `<li class="empty-note">Foods you log will show up here.</li>`;
    }
}

// Manual

const manualForm = $("#manual-form");

// Protein and carbs are 4 kcal/g, fat is 9 kcal/g
function estimateManualCalories() {
    return Number(manualForm.elements.protein.value) * 4
        + Number(manualForm.elements.carbs.value) * 4
        + Number(manualForm.elements.fat.value) * 9;
}

manualForm.addEventListener("input", () => {
    manualForm.elements.calories.placeholder = `~${fmt(estimateManualCalories())}`;
});

manualForm.addEventListener("submit", event => {
    event.preventDefault();
    const caloriesInput = manualForm.elements.calories.value;
    const food = {
        name: manualForm.elements.name.value.trim(),
        brand: "",
        source: "Custom",
        sourceDetail: "",
        barcode: "",
        basis: "serving",
        calories: caloriesInput === "" ? estimateManualCalories() : Number(caloriesInput),
        protein: Number(manualForm.elements.protein.value),
        carbs: Number(manualForm.elements.carbs.value),
        fat: Number(manualForm.elements.fat.value),
        portions: [],
        labelImage: "",
        labelThumb: ""
    };
    manualForm.reset();
    manualForm.elements.calories.placeholder = "";
    openDetail(food);
    $("#detail-save").checked = !isFoodSaved(food);
});

// ---------- Detail step ----------

const amountInput = $("#detail-amount");

function openDetail(food, entry = null, amount = null) {
    detailFood = food;
    editingEntry = entry;

    if (entry) {
        $("#dialog-title").textContent = "Edit entry";
    }

    $("#detail-name").textContent = food.name;
    const meta = [food.brand, food.sourceDetail || food.source].filter(Boolean).join(" · ");
    $("#detail-meta").innerHTML = `${escapeHtml(meta)}<br>${fmt(food.calories)} kcal · ${macroLine(food)} ${basisText(food)}`;

    const labelLink = $("#detail-label-img");
    labelLink.classList.toggle("hidden", !food.labelImage);
    if (food.labelImage) {
        labelLink.href = food.labelImage;
        labelLink.querySelector("img").src = food.labelThumb;
    }

    const defaultAmount = food.basis === "100g" ? (food.portions[0]?.grams || 100) : 1;
    amountInput.value = entry ? entry.amount : (amount ?? defaultAmount);
    amountInput.step = food.basis === "100g" ? "1" : "0.25";
    $("#detail-unit").textContent = food.basis === "100g" ? "g" : "servings";
    $("#detail-meal").value = entry ? entry.meal : currentMeal;

    const portions = $("#detail-portions");
    portions.innerHTML = "";
    if (food.basis === "100g") {
        for (const portion of [{ label: "100 g", grams: 100 }, ...food.portions]) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = portion.label === "100 g" ? "100 g" : `${portion.label} (${fmt(portion.grams)} g)`;
            button.addEventListener("click", () => {
                amountInput.value = Math.round(portion.grams * 10) / 10;
                updatePreview();
            });
            portions.appendChild(button);
        }
    }

    const saved = isFoodSaved(food);
    $("#save-food-row").classList.toggle("hidden", saved);
    $("#detail-save").checked = false;

    $("#detail-back").classList.toggle("hidden", entry !== null);
    $("#detail-delete").classList.toggle("hidden", entry === null);
    $("#detail-submit").textContent = entry ? "Update" : "Add";

    stopScan(video);
    $("#pick-step").classList.add("hidden");
    $("#detail-step").classList.remove("hidden");
    updatePreview();

    if (!dialog.open) {
        dialog.showModal();
    }
}

function updatePreview() {
    const macros = computeMacros(detailFood, Number(amountInput.value) || 0);
    for (const macro of MACROS) {
        $(`#preview-${macro}`).textContent = fmt(macros[macro]) + (macro === "calories" ? "" : " g");
    }
}

amountInput.addEventListener("input", updatePreview);

$("#detail-back").addEventListener("click", showPickStep);

$("#detail-delete").addEventListener("click", () => {
    deleteEntry(dateKey(currentDate), editingEntry.id);
    closeDialog();
    renderToday();
});

$("#detail-step").addEventListener("submit", event => {
    event.preventDefault();
    const amount = Number(amountInput.value);
    if (!(amount > 0)) {
        return;
    }

    const entry = {
        id: editingEntry ? editingEntry.id : crypto.randomUUID(),
        meal: $("#detail-meal").value,
        food: detailFood,
        amount: amount,
        ...computeMacros(detailFood, amount)
    };

    const key = dateKey(currentDate);
    if (editingEntry) {
        updateEntry(key, entry);
    } else {
        addEntry(key, entry);
    }
    if ($("#detail-save").checked) {
        saveFood(detailFood);
    }

    closeDialog();
    renderToday();
});

renderToday();
