import ExcelJS from 'exceljs';
import { ValidationError } from '../../../core/auth/errors.js';
import { FoodRestaurant } from '../restaurant/models/restaurant.model.js';
import { FoodItem } from '../admin/models/food.model.js';
import { FoodCategory } from '../admin/models/category.model.js';
import { uploadImageBuffer } from '../../../services/localUpload.service.js';
import { saveImageFromUrl, checkImageUrl, isImageUrl, splitImageList, addDropdown, MAX_BULK_ROWS, sheetName, markTemplateOwner, spellingIssue } from './bulkImage.js';
import { normalizePublicCode, isPublicCode } from '../../../utils/publicCode.js';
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
        else if ('formula' in value || 'sharedFormula' in value) value = value.result; // no result = empty cell
        else if ('hyperlink' in value) value = value.text || value.hyperlink;
    }
    return value == null ? '' : String(value).trim();
};

export async function parseWorkbookRows(buffer) {
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer);
    } catch {
        throw new ValidationError('This excel file could not be read. Download the template again, paste your rows into it and upload that file.');
    }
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
        // "EXAMPLE - " rows of the downloaded template are never imported.
        if (hasValue && !/^example\s*-/i.test(obj.foodname || obj.name || obj.productname || obj.addonname || '')) rows.push(obj);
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
    if (!trimmed) throw new ValidationError('Restaurant ID is required');
    const exact = `^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    const matches = await FoodRestaurant.find({ restaurantName: { $regex: exact, $options: 'i' } })
        .select('_id')
        .limit(2)
        .lean();
    if (matches.length === 0) throw new ValidationError(`Restaurant "${trimmed}" not found`);
    if (matches.length > 1) throw new ValidationError(`Multiple restaurants match "${trimmed}" — rename one or use a more specific name`);
    return String(matches[0]._id);
}

/** Admin common template: the row's "Restaurant ID" (REST482910, or the long database id) picks the restaurant; the older "Restaurant Name" still works. */
async function resolveRestaurantTarget(row) {
    const id = String(row.restaurantid || '').trim();
    if (!id) return resolveRestaurantIdByName(row.restaurantname);
    const found = isPublicCode(id, 'REST')
        ? await FoodRestaurant.findOne({ publicCode: normalizePublicCode(id) }).select('_id').lean()
        : /^[a-f\d]{24}$/i.test(id) ? await FoodRestaurant.findById(id).select('_id').lean() : null;
    if (!found) throw new ValidationError(`Restaurant ID "${id}" not found`);
    return String(found._id);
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
    const restaurant = await FoodRestaurant.findById(restaurantId).select('pureVegRestaurant restaurantName publicCode').lean();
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
    // This restaurant's categories that are not usable yet (waiting for approval, rejected or switched off).
    const own = await FoodCategory.find({ restaurantId, _id: { $nin: docs.map((d) => d._id) } })
        .select('name foodTypeScope approvalStatus isActive adminDeactivated').lean();
    const ownByName = new Map(own.map((doc) => [norm(doc.name), doc]));
    return { restaurant, byName, ownByName };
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
export async function bulkCreateFoods({ rows, imagesMap, isAdmin, restaurantId, dryRun = false, folder = 'food/items', onProgress }) {
    const { createFood, updateFood } = await import('../admin/services/admin.service.js');
    const { createRestaurantFood, updateRestaurantFood } = await import('../restaurant/services/restaurantFood.service.js');
    const { createRestaurantCategory } = await import('../restaurant/services/restaurantCategory.service.js');
    const { approveCategory } = await import('../admin/services/admin.service.js');

    const created = [];
    const updated = [];
    const deleted = [];
    const failed = [];
    const ok = [];
    const categoryCache = new Map();
    const seenInFile = new Map();
    const preview = []; // one entry per excel row, shown as the overview table
    const newCategories = [];

    let rowsDone = 0;
    for (const row of rows) {
        onProgress?.(rowsDone++);
        const name = String(row.foodname || row.name || '').trim();
        const view = {
            row: row.rowNumber, name, category: row.category || row.categoryname || '', newCategory: false,
            foodType: row.foodtype || '', price: row.variants || row.price || '', image: row.imageurl || row.image || '',
            action: 'error', errors: [],
        };
        preview.push(view);
        try {
            const issues = [];
            if (!name) issues.push('Food Name is required');
            if (name.length > 200) issues.push('Food Name is too long (max 200)');

            // A restaurant (or the admin's selected one) always wins over any Restaurant ID typed in the file.
            const targetId = restaurantId || await resolveRestaurantTarget(row);
            if (!categoryCache.has(targetId)) categoryCache.set(targetId, await loadRestaurantCategories(targetId));
            const { restaurant, byName, ownByName } = categoryCache.get(targetId);
            view.restaurant = restaurant.restaurantName || '';

            const categoryName = String(row.category || row.categoryname || '').trim();

            // Item ID (from "Download existing items") wins over the name, so a row can rename its item.
            const itemId = String(row.itemid || '').trim();
            let existing = null;
            if (itemId) {
                existing = /^[a-f\d]{24}$/i.test(itemId) ? await FoodItem.findOne({ _id: itemId, restaurantId: targetId }).lean() : null;
                if (!existing) issues.push(`Item ID "${itemId}" not found in this restaurant`);
                else {
                    const targetCat = categoryName || existing.categoryName || '';
                    if (name && norm(name) !== norm(existing.name)
                        && await FoodItem.exists({
                            restaurantId: targetId,
                            _id: { $ne: existing._id },
                            name: exactName(name),
                            ...(targetCat ? { categoryName: exactName(targetCat) } : {}),
                        })) {
                        issues.push(`Another item is already named "${name}" in this category`);
                    }
                }
            } else if (name) {
                existing = await FoodItem.findOne({
                    restaurantId: targetId,
                    name: exactName(name),
                    ...(categoryName ? { categoryName: exactName(categoryName) } : {}),
                }).lean();
            }

            // Action = Delete removes one existing item; it needs the Item ID, a name match is never enough.
            if (norm(row.action) === 'delete') {
                if (!itemId) throw new ValidationError('Item ID is required to delete an item (use "Download existing items")');
                if (!existing) throw new ValidationError(issues.find((i) => i.startsWith('Item ID')) || 'Item not found');
                view.action = 'delete';
                view.name = name || existing.name;
                view.category = existing.categoryName || '';
                if (dryRun) { ok.push({ row: row.rowNumber, name: view.name, action: 'delete' }); continue; }
                const { deleteFood } = await import('../admin/services/admin.service.js');
                const { deleteRestaurantFood } = await import('../restaurant/services/restaurantFood.service.js');
                if (isAdmin) await deleteFood(String(existing._id));
                else await deleteRestaurantFood(targetId, String(existing._id));
                deleted.push({ row: row.rowNumber, id: String(existing._id), name: view.name });
                continue;
            }
            if (issues.length && issues.some((i) => i.startsWith('Item ID'))) throw new ValidationError(issues.join(' | '));

            let category = categoryName ? byName.get(norm(categoryName)) : null;
            let isNewCategory = false;
            if (categoryName && !category) {
                const own = ownByName.get(norm(categoryName));
                if (own?.approvalStatus === 'rejected') issues.push(`Category "${own.name}" was rejected by admin`);
                else if (own && (own.isActive === false || own.adminDeactivated)) issues.push(`Category "${own.name}" is switched off`);
                else if (own) { category = own; view.newCategory = true; }
                else {
                    const unknown = rows
                        .filter((r) => restaurantId || norm(r.restaurantid || r.restaurantname) === norm(row.restaurantid || row.restaurantname))
                        .map((r) => String(r.category || r.categoryname || ''))
                        .filter((n) => n && !byName.has(norm(n)) && !ownByName.has(norm(n)));
                    const typo = spellingIssue(categoryName, [...byName.values(), ...ownByName.values()].map((c) => c.name), unknown);
                    if (typo) issues.push(typo);
                    else if (categoryName.length > 200) issues.push('Category name is too long');
                    else { isNewCategory = true; view.newCategory = true; }
                }
            }
            if (!categoryName && !existing) issues.push('Category is required');

            let foodType;
            try { foodType = parseFoodType(row.foodtype); } catch (err) { issues.push(err.message); }
            const finalType = foodType || existing?.foodType || 'Veg';
            view.foodType = finalType;
            if (!view.category) view.category = existing?.categoryName || '';
            if (!view.price && existing) view.price = String(existing.price ?? '');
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

            const fileKey = !itemId && name ? `${targetId}:${norm(name)}:${norm(categoryName)}` : '';
            const firstSeenRow = fileKey ? seenInFile.get(fileKey) : undefined;
            if (fileKey && firstSeenRow === undefined) {
                seenInFile.set(fileKey, row.rowNumber);
            }

            if (issues.length) throw new ValidationError(issues.join(' | '));
            const isInFileDuplicate = Boolean(firstSeenRow);
            view.action = (existing || isInFileDuplicate) ? 'update' : 'create';
            if (isInFileDuplicate) {
                view.duplicateOfRow = firstSeenRow;
                view.note = `Duplicate of Row ${firstSeenRow} (same Name & Category) — will update instead of creating new`;
            } else if (existing) {
                view.note = 'Matches an existing item in this restaurant — will update';
            }
            if (dryRun) {
                ok.push({ row: row.rowNumber, name, action: view.action });
                if (isNewCategory && !newCategories.some((n) => norm(n) === norm(categoryName))) newCategories.push(categoryName);
                continue;
            }

            const image = await uploadRowImage(row, imagesMap, folder);

            if (isNewCategory) {
                // The diet type covers every row that uses this category.
                const types = new Set(rows
                    .filter((r) => norm(r.category || r.categoryname) === norm(categoryName))
                    .map((r) => (/non|egg/i.test(r.foodtype || '') ? 'Non-Veg' : 'Veg')));
                const foodTypeScope = restaurant.pureVegRestaurant ? 'Veg' : types.size > 1 ? 'Both' : [...types][0] || finalType;
                const added = await createRestaurantCategory(targetId, { name: categoryName, foodTypeScope });
                category = isAdmin ? await approveCategory(String(added._id)) : added; // admin is the approver
                (isAdmin ? byName : ownByName).set(norm(categoryName), category);
                newCategories.push(categoryName);
            }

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
                    : await updateRestaurantFood(targetId, String(existing._id), body, { allowPending: true });
                updated.push({
                    row: row.rowNumber,
                    id: String(doc._id),
                    name,
                    reason: isInFileDuplicate
                        ? `Duplicate of Row ${firstSeenRow} (same Name & Category)`
                        : 'Matched existing item',
                });
            } else {
                body.foodType = finalType;
                doc = isAdmin
                    ? await createFood({ ...body, restaurantId: targetId })
                    : await createRestaurantFood(targetId, body, { allowPending: true });
                created.push({ row: row.rowNumber, id: String(doc._id), name });
            }
        } catch (err) {
            const reason = err?.message || 'Failed to save this item';
            failed.push({ row: row.rowNumber, name, reason });
            Object.assign(view, { action: 'error', errors: reason.split(' | ') });
        }
    }

    if (!dryRun && !isAdmin && newCategories.length) {
        const { notifyAdminsSafely } = await import('../../../core/notifications/firebase.service.js');
        void notifyAdminsSafely({
            title: 'New category approval request',
            body: `Bulk upload added categories for approval: ${newCategories.join(', ')}`,
            data: { type: 'approval_request', subType: 'category' },
        });
    }

    return { dryRun, ok, created, updated, deleted, failed, rows: preview, newCategories, totalRows: rows.length };
}

export async function bulkCreateAddons({ rows, imagesMap, isAdmin, restaurantId, folder = 'appzeto/bulk/addons', onProgress }) {
    const { createRestaurantAddon } = await import('../restaurant/services/restaurantAddon.service.js');

    const created = [];
    const failed = [];

    let rowsDone = 0;
    for (const row of rows) {
        onProgress?.(rowsDone++);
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

            const doc = await createRestaurantAddon(restaurantId || await resolveRestaurantTarget(row), body);

            created.push({ row: row.rowNumber, id: String(doc._id), name });
        } catch (err) {
            failed.push({ row: row.rowNumber, name, reason: err?.message || 'Failed to create this item' });
        }
    }

    return { created, failed, totalRows: rows.length };
}

export async function generateTemplateBuffer({ kind, includeRestaurant, restaurantId, withItems = false }) {
    const workbook = new ExcelJS.Workbook();
    const context = restaurantId ? await loadRestaurantCategories(restaurantId) : null;
    // The tab carries the restaurant's name so the file is recognisable when opened.
    const sheet = workbook.addWorksheet(sheetName(context?.restaurant.restaurantName, kind === 'food' ? 'Foods' : 'Addons'));

    const baseHeaders = kind === 'food'
        ? ['Food Name', 'Description', 'Price', 'Food Type', 'Category', 'Variants', 'Image URL']
        : ['Addon Name', 'Description', 'Price', 'Food Type', 'Image URL'];
    // Item ID stays the LAST column: the pure-veg formula below reads column A as the name.
    // Admin common template: Restaurant ID picks the restaurant of each row. An admin export carries it prefilled.
    const headers = [...(includeRestaurant && (!restaurantId || withItems) ? ['Restaurant ID'] : []), ...baseHeaders, ...(withItems ? ['Action', 'Item ID'] : [])];

    sheet.addRow(headers);
    sheet.getRow(1).font = { bold: true };
    headers.forEach((header, i) => { sheet.getColumn(i + 1).width = header === 'Image URL' ? 70 : 24; });

    // The data sheet must stay first; the importer reads only that one.
    const notes = workbook.addWorksheet('Instructions');
    [
        context ? `Restaurant: ${context.restaurant.restaurantName}` : 'Restaurant ID: copy it (like REST482910) from the "Restaurants" sheet of this file. Each row is added to the restaurant of its ID, so one file can hold many restaurants.',
        'Fill one row per item on the first sheet. The grey rows that start with EXAMPLE - only show how to fill; they are skipped on upload, so leave or delete them.',
        'Image URL = a direct http/https link to the picture (jpg, jpeg, png, webp, gif), up to 8MB.',
        'Food Type: pick from the dropdown (a pure veg restaurant is filled with Veg automatically).',
        kind === 'food' ? (context ? 'Category: pick from the dropdown, or type a new name. A new category added by a restaurant goes to admin for approval.' : 'Category: type the name of one of that restaurant\'s categories, or a new name (a new category added by admin is live at once).') : '',
        kind === 'food' ? 'Variants (optional) = Name:Price:Unit separated by ; e.g. Small:149:piece;Large:299:piece. Leave blank to use Price.' : '',
        kind === 'food' ? 'An item with the same name is updated; blank cells keep the current value.' : '',
        `Maximum ${MAX_BULK_ROWS} rows per file.`,
    ].filter(Boolean).forEach((line) => notes.addRow([line]));
    notes.getColumn(1).width = 110;

    if (withItems) {
        notes.addRow(['This file holds the current items. Change any cell and upload it back; blank cells keep the current value.']);
        notes.addRow(['Item ID (last column) must stay as it is: it is how each row finds its item. You may rename an item by editing Food Name.']);
        notes.addRow(['Delete the whole row to skip an item; a row without Item ID is added as a new item (or matched by name).']);
        notes.addRow(['To remove an item from the menu, choose Delete in its Action cell. It needs the Item ID, and the file check shows it before anything is deleted.']);
        const items = await FoodItem.find({ restaurantId }).sort({ name: 1 }).limit(MAX_BULK_ROWS).lean();
        const restaurantName = context?.restaurant.restaurantName;
        for (const it of items) {
            const variants = (it.variants || []).map((v) => `${v.name}:${v.price}:${v.unit || 'piece'}`).join(';');
            const values = {
                'Food Name': it.name, 'Description': it.description || '', 'Price': variants ? '' : it.price ?? '',
                'Food Type': it.foodType || '', 'Category': it.categoryName || '', 'Variants': variants,
                'Image URL': it.image || '', 'Item ID': String(it._id), 'Restaurant ID': context?.restaurant.publicCode || String(restaurantId), 'Action': '',
            };
            sheet.addRow(headers.map((h) => values[h] ?? ''));
        }
        sheet.getColumn(headers.length).width = 28;
    }

    const column = (title) => headers.indexOf(title) + 1;
    if (withItems) addDropdown(workbook, sheet, column('Action'), ['Delete']);
    if (includeRestaurant && !restaurantId) {
        // shortcut: lists the first 5000 restaurants, an admin with more can still copy an id from the restaurant page.
        const list = workbook.addWorksheet('Restaurants');
        list.addRow(['Restaurant ID', 'Restaurant Name']);
        list.getRow(1).font = { bold: true };
        list.getColumn(1).width = 28;
        list.getColumn(2).width = 40;
        const all = await FoodRestaurant.find({}).select('restaurantName publicCode').sort({ restaurantName: 1 }).limit(5000).lean();
        all.forEach((r) => list.addRow([r.publicCode || String(r._id), r.restaurantName || '']));
    }
    // Filled sample rows are written into the sheet itself further down.
    const sample = workbook.getWorksheet('Restaurants')?.getRow(2);
    const exampleRows = kind === 'food'
        ? [
            { 'Food Name': 'Paneer Butter Masala', 'Description': 'Creamy paneer curry', 'Price': 249, 'Food Type': 'Veg', 'Category': 'Main Course', 'Image URL': 'https://example.com/paneer.jpg' },
            { 'Food Name': 'Margherita Pizza', 'Description': 'Size wise price: leave Price blank', 'Food Type': 'Veg', 'Category': 'Pizza', 'Variants': 'Small:149:piece;Large:299:piece' },
            { 'Food Name': 'Chicken Biryani', 'Price': 299, 'Food Type': 'Non-Veg', 'Category': 'Biryani' },
        ]
        : [{ 'Addon Name': 'Extra Cheese', 'Description': 'One slice', 'Price': 30, 'Food Type': 'Veg' }, { 'Addon Name': 'Cold Drink', 'Price': 40, 'Food Type': 'Veg' }];

    addDropdown(workbook, sheet, column('Food Type'), context?.restaurant.pureVegRestaurant ? ['Veg'] : ['Veg', 'Non-Veg']);
    if (context) addDropdown(workbook, sheet, column('Category'), [...context.byName.values()].map((c) => c.name), { allowOther: true });
    if (context?.restaurant.pureVegRestaurant && !withItems) {
        const letter = sheet.getColumn(column('Food Type')).letter;
        // Shows "Veg" as soon as the row has a name; empty rows stay empty.
        for (let r = 2; r <= MAX_BULK_ROWS + 1; r += 1) sheet.getCell(`${letter}${r}`).value = { formula: `IF(A${r}="","","Veg")`, result: '' };
    }

    // Grey "EXAMPLE - " rows show how to fill the sheet; the importer skips them, so they can stay or be deleted.
    if (!withItems) {
        const nameHeader = kind === 'food' ? 'Food Name' : 'Addon Name';
        exampleRows.forEach((values, i) => {
            const row = sheet.getRow(i + 2);
            headers.forEach((h, c) => {
                row.getCell(c + 1).value = h === 'Restaurant ID' ? sample?.getCell(1).value || '' : h === nameHeader ? `EXAMPLE - ${values[h]}` : values[h] ?? '';
            });
            row.font = { italic: true, color: { argb: 'FF808080' } };
        });
    }

    if (context) markTemplateOwner(workbook, restaurantId, context.restaurant.restaurantName);

    return workbook.xlsx.writeBuffer();
}
