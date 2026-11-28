const STORAGE_KEY = "dietTracker";

const DEFAULT_STATE = {
    goals: { calories: 2200, protein: 150, carbs: 240, fat: 70 },
    apiKey: "",
    days: {},
    savedFoods: []
};

export const MACROS = ["calories", "protein", "carbs", "fat"];

export let state = load();

function load() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
        return structuredClone(DEFAULT_STATE);
    }
    return { ...structuredClone(DEFAULT_STATE), ...JSON.parse(raw) };
}

export function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function replaceState(newState) {
    state = { ...structuredClone(DEFAULT_STATE), ...newState };
    save();
}

// ---------- Dates ----------

export function dateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

// ---------- Entries ----------

export function getEntries(key) {
    return state.days[key] || [];
}

export function addEntry(key, entry) {
    if (!state.days[key]) {
        state.days[key] = [];
    }
    state.days[key].push(entry);
    save();
}

export function updateEntry(key, entry) {
    const entries = getEntries(key);
    const index = entries.findIndex(e => e.id === entry.id);
    entries[index] = entry;
    save();
}

export function deleteEntry(key, id) {
    state.days[key] = getEntries(key).filter(e => e.id !== id);
    if (state.days[key].length === 0) {
        delete state.days[key];
    }
    save();
}

export function copyDay(fromKey, toKey) {
    const copies = getEntries(fromKey).map(e => ({ ...e, id: crypto.randomUUID() }));
    state.days[toKey] = [...getEntries(toKey), ...copies];
    save();
}

export function sumEntries(entries) {
    const total = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    for (const entry of entries) {
        for (const macro of MACROS) {
            total[macro] += entry[macro];
        }
    }
    return total;
}

// Unique foods from the most recent entries, newest first
export function getRecentFoods(limit) {
    const keys = Object.keys(state.days).sort().reverse();
    const seen = new Set();
    const foods = [];
    for (const key of keys) {
        const entries = [...state.days[key]].reverse();
        for (const entry of entries) {
            if (!seen.has(entry.food.name)) {
                seen.add(entry.food.name);
                foods.push({ food: entry.food, amount: entry.amount });
            }
            if (foods.length >= limit) {
                return foods;
            }
        }
    }
    return foods;
}

// ---------- Saved foods ----------

export function isFoodSaved(food) {
    return state.savedFoods.some(f => f.name === food.name && f.source === food.source);
}

export function saveFood(food) {
    if (!isFoodSaved(food)) {
        state.savedFoods.push(food);
        state.savedFoods.sort((a, b) => a.name.localeCompare(b.name));
        save();
    }
}

export function removeSavedFood(food) {
    state.savedFoods = state.savedFoods.filter(f => !(f.name === food.name && f.source === food.source));
    save();
}

// ---------- Settings ----------

export function setGoals(goals) {
    state.goals = goals;
    save();
}

export function setApiKey(apiKey) {
    state.apiKey = apiKey;
    save();
}
