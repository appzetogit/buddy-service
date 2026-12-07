import ExcelJS from 'exceljs';
import { ValidationError } from '../../../core/auth/errors.js';
import { FoodRestaurant } from '../restaurant/models/restaurant.model.js';
import { FoodItem } from '../admin/models/food.model.js';
import { FoodCategory } from '../admin/models/category.model.js';
import { uploadImageBuffer } from '../../../services/localUpload.service.js';
import { saveImageFromUrl, checkImageUrl, isImageUrl, splitImageList, addDropdown, MAX_BULK_ROWS, sheetName, markTemplateOwner } from './bulkImage.js';
import { ACTIVE_PUBLIC_CATEGORY_FILTER, GLOBAL_CATEGORY_FILTER, categoryAllowsFoodType } from './categoryWorkflow.js';

// Bulk Excel import for Foods and Addons, shared by both the admin panel and
// the restaurant dashboard so every caller reuses the exact same per-item
// create functions (createFood/createRestaurantFood, createRestaurantAddon/
// createRestaurantAddonAdmin) instead of re-validating anything itself.

const norm = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s_]+/g, '');

const cellText = (cell) => {
    let value = cell.value;
    if (value && typeof value === 'object') {
        if ('richText' in value) value = value.richText.map((part) => part.text).join('');
        else if ('text' in value) value = value.text?.richText ? value.text.richText.map((part) => part.text).join('') : value.text;
        else if ('result' in value) value = value.result; // formula
        else if ('hyperlink' in value) value = value.text || value.hyperlink;
    }
    return value == null ? '' : String(value).trim();
};

export async function parseWorkbookRows(buffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new ValidationError('The excel file has no sheet');

    const headers = [];
    sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
        headers[colNumber] = norm(cellText(cell));
    });

    const rows = [];
    for (let r = 2; r <= sheet.rowCount; r += 1) {
        const row = sheet.getRow(r);
        if (row.cellCount === 0) continue;
        const obj = { rowNumber: r };
        let hasValue = false;
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
            const key = headers[colNumber];
            if (!key) return;
            const value = cellText(cell);
            if (value) hasValue = true;
            obj[key] = value;
        });
        if (hasValue) rows.push(obj);
    }
    if (rows.length > MAX_BULK_ROWS) throw new ValidationError(`Maximum ${MAX_BULK_ROWS} rows per upload`);
    return rows;
}

export function buildImageMap(files = []) {
    const map = new Map();
    for (const file of files) {
        if (file?.originalname) map.set(norm(file.originalname), file);
    }
    return map;
}

// "Small:149:piece;Medium:199:piece" -> [{name, price, unit}]
export function parseVariantsCell(value) {
    if (!value) return [];
    return String(value)
        .split(';')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
            const [name, price, unit] = chunk.split(':').map((part) => (part || '').trim());
            return { name, price: Number(price), unit: unit || 'piece' };
        })
        .filter((v) => v.name && Number.isFinite(v.price) && v.price > 0);
}

async function resolveRestaurantIdByName(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new ValidationError('Restaurant Name is required');
    const exact = `^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    const matches = await FoodRestaurant.find({ restaurantName: { $regex: exact, $options: 'i' } })
        .select('_id')
        .limit(2)
        .lean();
    if (matches.length === 0) throw new ValidationError(`Restaurant "${trimmed}" not found`);
    if (matches.length > 1) throw new ValidationError(`Multiple restaurants match "${trimmed}" — rename one or use a more specific name`);
    return String(matches[0]._id);
}

async function uploadRowImage(row, imagesMap, folder) {
    const filename = row.imageurl || row.image;
    if (!filename) return '';
    if (isImageUrl(filename)) return (await saveImageFromUrl(splitImageList(filename)[0], folder)).url;
    const file = imagesMap.get(norm(filename));
    if (!file) throw new ValidationError(`Image "${filename}" was not found among the uploaded images`);
    return uploadImageBuffer(file.buffer, folder);
}

/** Categories this restaurant may use: its own + global, approved and active (pure veg: veg only). Own ones win a name clash. */
async function loadRestaurantCategories(restaurantId) {
    const restaurant = await FoodRestaurant.findById(restaurantId).select('pureVegRestaurant restaurantName').lean();
    if (!restaurant) throw new ValidationError('Restaurant not found');
    const approved = [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false }, isApproved: { $ne: false } }];
    const docs = await FoodCategory.find({
        ...ACTIVE_PUBLIC_CATEGORY_FILTER,
        ...(restaurant.pureVegRestaurant ? { foodTypeScope: 'Veg' } : {}),
        $and: [{ $or: [{ restaurantId }, ...GLOBAL_CATEGORY_FILTER] }, { $or: approved }],
    }).select('name restaurantId foodTypeScope').sort({ name: 1 }).lean();
    const byName = new Map();
    for (const doc of docs) {
        const key = norm(doc.name);
        if (!byName.has(key) || doc.restaurantId) byName.set(key, doc);
    }
    return { restaurant, byName };
}

const parseFoodType = (value) => {
    const key = norm(value).replace(/-/g, '');
    if (!key) return undefined;
    if (key === 'veg') return 'Veg';
    if (key === 'nonveg' || key === 'egg') return 'Non-Veg';
    throw new ValidationError('Food Type must be "Veg" or "Non-Veg"');
};

const exactName = (name) => ({ $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' });

/** `dryRun` = validate only: every problem of every row is reported and nothing is saved. */
export async function bulkCreateFoods({ rows, imagesMap, isAdmin, restaurantId, dryRun = false, folder = 'food/items' }) {
    const { createFood, updateFood } = await import('../admin/services/admin.service.js');
    const { createRestaurantFood, updateRestaurantFood } = await import('../restaurant/services/restaurantFood.service.js');

    const created = [];
    const updated = [];
    const failed = [];
    const ok = [];
    const categoryCache = new Map();

    for (const row of rows) {
        const name = String(row.foodname || row.name || '').trim();
        try {
            const issues = [];
            if (!name) issues.push('Food Name is required');
            if (name.length > 200) issues.push('Food Name is too long (max 200)');

            const targetId = restaurantId || await resolveRestaurantIdByName(row.restaurantname);
            if (!categoryCache.has(targetId)) categoryCache.set(targetId, await loadRestaurantCategories(targetId));
            const { restaurant, byName } = categoryCache.get(targetId);

            const existing = name ? await FoodItem.findOne({ restaurantId: targetId, name: exactName(name) }).lean() : null;

            const categoryName = row.category || row.categoryname || '';
            const category = categoryName ? byName.get(norm(categoryName)) : null;
            if (categoryName && !category) issues.push(`Category "${categoryName}" not found for this restaurant`);
            if (!categoryName && !existing) issues.push('Category is required');

            let foodType;
            try { foodType = parseFoodType(row.foodtype); } catch (err) { issues.push(err.message); }
            const finalType = foodType || existing?.foodType || 'Veg';
            if (restaurant.pureVegRestaurant && finalType !== 'Veg') issues.push('Pure veg restaurant cannot have Non-Veg food');
            if (category && !categoryAllowsFoodType(category.foodTypeScope, finalType)) {
                issues.push(`Category "${category.name}" is ${category.foodTypeScope} only, but Food Type is ${finalType}`);
            }

            const variants = parseVariantsCell(row.variants);
            const variantCount = String(row.variants || '').split(';').filter((c) => c.trim()).length;
            if (variants.length !== variantCount) issues.push('Variants format is Name:Price:Unit;Name:Price:Unit (price above 0)');
            const price = row.price ? Number(row.price) : undefined;
            if (price !== undefined && !(price > 0)) issues.push(`Price "${row.price}" must be a number above 0`);
            if (!existing && !row.variants && price === undefined) issues.push('Price is required when no Variants are given');

            const imageCell = row.imageurl || row.image || '';
            if (dryRun && imageCell) {
                try {
                    if (isImageUrl(imageCell)) await checkImageUrl(splitImageList(imageCell)[0]);
                    else if (!imagesMap.get(norm(imageCell))) issues.push(`Image URL "${imageCell}" must start with http or https`);
                } catch (err) { issues.push(err.message); }
            }

            if (issues.length) throw new ValidationError(issues.join(' | '));
            if (dryRun) {
                ok.push({ row: row.rowNumber, name, action: existing ? 'update' : 'create' });
                continue;
            }

            const image = await uploadRowImage(row, imagesMap, folder);

            // A blank cell means "leave as it is" when the item already exists.
            const body = { name };
            if (row.description) body.description = row.description;
            if (category) Object.assign(body, { categoryId: String(category._id), categoryName: category.name });
            if (foodType) body.foodType = foodType;
            if (image) body.image = image;
            if (variants.length) {
                // Keep the id of a same-named variant so carts that already hold it stay valid.
                body.variants = variants.map((v) => {
                    const old = existing?.variants?.find((o) => norm(o.name) === norm(v.name));
                    return old ? { ...v, _id: String(old._id) } : v;
                });
            } else if (price !== undefined) {
                body.price = price;
                if (existing?.variants?.length) body.variants = [];
            }

            let doc;
            if (existing) {
                doc = isAdmin
                    ? await updateFood(String(existing._id), body)
                    : await updateRestaurantFood(targetId, String(existing._id), body);
                updated.push({ row: row.rowNumber, id: String(doc._id), name });
            } else {
                body.foodType = finalType;
                doc = isAdmin
                    ? await createFood({ ...body, restaurantId: targetId })
                    : await createRestaurantFood(targetId, body);
                created.push({ row: row.rowNumber, id: String(doc._id), name });
            }
        } catch (err) {
            failed.push({ row: row.rowNumber, name, reason: err?.message || 'Failed to save this item' });
        }
    }

    return { dryRun, ok, created, updated, failed, totalRows: rows.length };
}

export async function bulkCreateAddons({ rows, imagesMap, isAdmin, restaurantId, folder = 'appzeto/bulk/addons' }) {
    const { createRestaurantAddon } = await import('../restaurant/services/restaurantAddon.service.js');

    const created = [];
    const failed = [];

    for (const row of rows) {
        const name = row.addonname || row.name || '';
        try {
            if (!name) throw new ValidationError('Addon Name is required');
            const priceNum = Number(row.price);
            if (!Number.isFinite(priceNum) || priceNum < 0) throw new ValidationError('A valid Price is required');
            const image = await uploadRowImage(row, imagesMap, folder);

            const body = {
                name,
                description: row.description || '',
                price: priceNum,
                foodType: /non/i.test(row.foodtype || '') ? 'Non-Veg' : 'Veg',
                image,
                images: image ? [image] : []
            };

            const doc = await createRestaurantAddon(restaurantId || await resolveRestaurantIdByName(row.restaurantname), body);

            created.push({ row: row.rowNumber, id: String(doc._id), name });
        } catch (err) {
            failed.push({ row: row.rowNumber, name, reason: err?.message || 'Failed to create this item' });
        }
    }

    return { created, failed, totalRows: rows.length };
}

export async function generateTemplateBuffer({ kind, includeRestaurant, restaurantId }) {
    const workbook = new ExcelJS.Workbook();
    const context = restaurantId ? await loadRestaurantCategories(restaurantId) : null;
    // The tab carries the restaurant's name so the file is recognisable when opened.
    const sheet = workbook.addWorksheet(sheetName(context?.restaurant.restaurantName, kind === 'food' ? 'Foods' : 'Addons'));

    const baseHeaders = kind === 'food'
        ? ['Food Name', 'Description', 'Price', 'Food Type', 'Category', 'Variants', 'Image URL']
        : ['Addon Name', 'Description', 'Price', 'Food Type', 'Image URL'];
    const headers = includeRestaurant && !restaurantId ? ['Restaurant Name', ...baseHeaders] : baseHeaders;

    sheet.addRow(headers);
    sheet.getRow(1).font = { bold: true };
    headers.forEach((header, i) => { sheet.getColumn(i + 1).width = header === 'Image URL' ? 70 : 24; });

    // The data sheet must stay first; the importer reads only that one.
    const notes = workbook.addWorksheet('Instructions');
    [
        context ? `Restaurant: ${context.restaurant.restaurantName}` : 'Restaurant Name must exactly match an existing restaurant.',
        'Fill one row per item on the first sheet.',
        'Image URL = a direct http/https link to the picture (jpg, jpeg, png, webp, gif), up to 8MB.',
        'Food Type and Category: pick from the dropdown in the cell.',
        kind === 'food' ? 'Variants (optional) = Name:Price:Unit separated by ; e.g. Small:149:piece;Large:299:piece. Leave blank to use Price.' : '',
        kind === 'food' ? 'An item with the same name is updated; blank cells keep the current value.' : '',
        `Maximum ${MAX_BULK_ROWS} rows per file.`,
    ].filter(Boolean).forEach((line) => notes.addRow([line]));
    notes.getColumn(1).width = 110;

    const column = (title) => headers.indexOf(title) + 1;
    addDropdown(workbook, sheet, column('Food Type'), context?.restaurant.pureVegRestaurant ? ['Veg'] : ['Veg', 'Non-Veg']);
    if (context) addDropdown(workbook, sheet, column('Category'), [...context.byName.values()].map((c) => c.name));

    if (context) markTemplateOwner(workbook, restaurantId, context.restaurant.restaurantName);

    return workbook.xlsx.writeBuffer();
}
