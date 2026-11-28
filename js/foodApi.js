// Food data sources:
// - USDA FoodData Central (text search): lab-analyzed generic foods and manufacturer-submitted branded products
// - Open Food Facts (barcode lookup): crowdsourced from package labels, with a photo of the label to verify

const USDA_URL = "https://api.nal.usda.gov/fdc/v1/foods/search";
const OFF_URL = "https://world.openfoodfacts.org/api/v2/product/";

const USDA_TYPES = {
    generic: "Foundation,SR Legacy,Survey (FNDDS)",
    branded: "Branded"
};

// USDA nutrient ids
const PROTEIN_ID = 1003;
const FAT_ID = 1004;
const CARBS_ID = 1005;
const ENERGY_ID = 1008;
const ENERGY_ATWATER_SPECIFIC_ID = 2048;
const ENERGY_ATWATER_GENERAL_ID = 2047;

export async function searchUsda(query, type, apiKey) {
    const params = new URLSearchParams({
        api_key: apiKey || "DEMO_KEY",
        query: query,
        dataType: USDA_TYPES[type],
        pageSize: 25
    });
    const response = await fetch(`${USDA_URL}?${params}`);
    if (response.status === 429) {
        throw new Error("USDA rate limit reached. Add your own free API key in Goals → Food database.");
    }
    if (!response.ok) {
        throw new Error(`USDA search failed (${response.status}).`);
    }
    const data = await response.json();
    return data.foods.map(usdaToFood).filter(food => food.calories !== null);
}

// Barcode: try Open Food Facts first, then USDA branded products (searchable by UPC)
export async function lookupBarcode(code, apiKey) {
    const offFood = await lookupOpenFoodFacts(code);
    if (offFood) {
        return offFood;
    }
    const usdaFoods = await searchUsda(code, "branded", apiKey);
    return usdaFoods.find(food => food.barcode === code || food.barcode === code.padStart(12, "0")) || null;
}

async function lookupOpenFoodFacts(code) {
    const fields = "product_name,brands,nutriments,serving_size,serving_quantity,image_nutrition_small_url,image_nutrition_url";
    const response = await fetch(`${OFF_URL}${encodeURIComponent(code)}.json?fields=${fields}`);
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`Open Food Facts lookup failed (${response.status}).`);
    }
    const data = await response.json();
    if (data.status !== 1 || !data.product) {
        return null;
    }
    return offToFood(data.product, code);
}

function usdaToFood(item) {
    const nutrients = {};
    for (const n of item.foodNutrients) {
        nutrients[n.nutrientId] = n.value;
    }

    const calories = nutrients[ENERGY_ID] ?? nutrients[ENERGY_ATWATER_SPECIFIC_ID] ?? nutrients[ENERGY_ATWATER_GENERAL_ID] ?? null;

    const portions = [];
    const servingUnit = (item.servingSizeUnit || "").toLowerCase();
    if (item.servingSize && (servingUnit === "g" || servingUnit === "grm")) {
        portions.push({ label: item.householdServingFullText || "1 serving", grams: item.servingSize });
    }
    for (const measure of item.foodMeasures || []) {
        if (measure.gramWeight && measure.disseminationText && portions.length < 5) {
            portions.push({ label: measure.disseminationText, grams: measure.gramWeight });
        }
    }

    return {
        name: tidyName(item.description),
        brand: tidyName(item.brandName || item.brandOwner || ""),
        source: "USDA",
        sourceDetail: item.dataType,
        barcode: item.gtinUpc || "",
        basis: "100g",
        calories: calories,
        protein: Math.max(0, nutrients[PROTEIN_ID] || 0),
        carbs: Math.max(0, nutrients[CARBS_ID] || 0),
        fat: Math.max(0, nutrients[FAT_ID] || 0),
        portions: portions,
        labelImage: "",
        labelThumb: ""
    };
}

function offToFood(product, code) {
    const n = product.nutriments || {};

    let calories = n["energy-kcal_100g"];
    if (calories === undefined && n["energy_100g"] !== undefined) {
        calories = n["energy_100g"] / 4.184;
    }
    if (calories === undefined) {
        return null;
    }

    const portions = [];
    if (product.serving_quantity) {
        portions.push({ label: product.serving_size || "1 serving", grams: Number(product.serving_quantity) });
    }

    return {
        name: product.product_name || `Barcode ${code}`,
        brand: product.brands || "",
        source: "Open Food Facts",
        sourceDetail: "",
        barcode: code,
        basis: "100g",
        calories: calories,
        protein: n["proteins_100g"] || 0,
        carbs: n["carbohydrates_100g"] || 0,
        fat: n["fat_100g"] || 0,
        portions: portions,
        labelImage: product.image_nutrition_url || "",
        labelThumb: product.image_nutrition_small_url || product.image_nutrition_url || ""
    };
}

// Branded USDA names come in ALL CAPS, which is hard to read
function tidyName(text) {
    if (text !== text.toUpperCase()) {
        return text;
    }
    return text.toLowerCase().replace(/(^|[\s,(-])(\p{L})/gu, (match, start, letter) => start + letter.toUpperCase());
}
