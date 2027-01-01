import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import { QuickCategory } from '../../models/category.model.js';
import { clearContentCache } from '../../services/content.service.js';
import { generateUniqueSlug } from '../../utils/category.helpers.js';
import { createSellerProductController, updateSellerProductController, deleteSellerProductController } from '../controllers/seller.controller.js';
import { buildSellerCategoryTree } from './sellerCatalog.service.js';
import { Seller } from '../models/seller.model.js';
import { SellerProduct } from '../models/sellerProduct.model.js';
// Generic Excel-row / image helpers shared with the food module.
import { parseWorkbookRows, buildImageMap } from '../../../food/shared/bulkImport.service.js';
import { normalizePublicCode, isPublicCode } from '../../../../utils/publicCode.js';
import { saveImageFromUrl, checkImageUrl, isImageUrl, splitImageList, addDropdown, MAX_BULK_ROWS, sheetName, markTemplateOwner, spellingIssue } from '../../../food/shared/bulkImage.js';

export { parseWorkbookRows, buildImageMap };

const norm = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s_]+/g, '');
const normPath = (value) => String(value).split('>').map(norm).join('>');

const makeError = (message) => {
    const err = new Error(message);
    err.statusCode = 400;
    return err;
};

const exactCi = (value) => ({ $regex: `^${String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' });

/** Every selectable category as "Header > Category > Subcategory" (the dropdown values). */
async function listCategoryPaths() {
    const paths = new Map();
    const walk = (node, trail, ids) => {
        const names = [...trail, node.name];
        const next = { ...ids, [`${node.type}Id`]: String(node._id) };
        if (next.headerId && next.categoryId) {
            const label = names.join(' > ');
            paths.set(normPath(label), { label, ids: next });
        }
        node.children.forEach((child) => walk(child, names, next));
    };
    (await buildSellerCategoryTree()).forEach((root) => walk(root, [], {}));
    return paths;
}

const isSelectable = (doc) => doc.isActive !== false && doc.status !== 'inactive';

/**
 * Walks "Header > Category > Subcategory" through the categories. A missing Category / Subcategory is
 * returned in `missing` to be created; a missing header is an error (it carries commission and GST).
 */
function resolvePath(pathText, docs, allPaths) {
    const parts = String(pathText).split('>').map((p) => p.trim()).filter(Boolean);
    const issues = [];
    const found = [];
    const missing = [];
    if (parts.length < 2 || parts.length > 3) return { issues: [`Category "${pathText}" must be Header > Category or Header > Category > Subcategory`], found, missing };

    const types = ['header', 'category', 'subcategory'];
    for (const [level, part] of parts.entries()) {
        const parent = found[level - 1];
        const siblings = missing.length ? [] : docs.filter((d) => d.type === types[level] && (!level || String(d.parentId) === String(parent._id)));
        const same = siblings.filter((d) => norm(d.name) === norm(part));
        const doc = same.find(isSelectable) || same.find((d) => d.approvalStatus === 'pending') || same[0];
        if (doc) {
            if (!isSelectable(doc) && doc.approvalStatus !== 'pending') {
                issues.push(`Category "${doc.name}" is ${doc.approvalStatus === 'rejected' ? 'rejected by admin' : 'switched off'}`);
                break;
            }
            found.push(doc);
            continue;
        }
        // New names typed at this level in the same file, for the "two spellings" check.
        const newInFile = allPaths
            .map((p) => String(p).split('>').map((x) => x.trim()))
            .filter((p) => p[level] && p.slice(0, level).map(norm).join('>') === parts.slice(0, level).map(norm).join('>'))
            .map((p) => p[level])
            .filter((n) => !siblings.some((d) => norm(d.name) === norm(n)));
        const typo = spellingIssue(part, siblings.map((d) => d.name), newInFile);
        if (!level) {
            issues.push(typo || `Header category "${part}" not found. Only admin can add a header category.`);
            break;
        }
        if (typo) { issues.push(typo); break; }
        if (part.length > 100) { issues.push('Category name is too long (max 100)'); break; }
        missing.push({ name: part, type: types[level] });
    }
    return { issues, found, missing };
}

const idsOf = (chain) => Object.fromEntries(chain.map((doc) => [`${doc.type}Id`, String(doc._id)]));

/** Seller uploads create the category as pending + hidden; an admin upload creates it live. */
async function createCategories(found, missing, docs, isAdmin) {
    for (const { name, type } of missing) {
        const doc = await QuickCategory.create({
            name,
            type,
            parentId: found[found.length - 1]._id,
            slug: (await generateUniqueSlug(name)) || `category-${new mongoose.Types.ObjectId()}`,
            status: isAdmin ? 'active' : 'inactive',
            isActive: isAdmin,
            approvalStatus: isAdmin ? 'approved' : 'pending',
            approvedAt: isAdmin ? new Date() : null,
        });
        found.push(doc.toObject());
        docs.push(found[found.length - 1]);
    }
}

// "Small:100:90:20;Large:150:140:10" -> [{name, price, salePrice, stock}]. SalePrice may be blank.
export function parseSellerVariantsCell(value) {
    if (!value) return [];
    return String(value)
        .split(';')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
            const [name, price, salePrice, stock] = chunk.split(':').map((part) => (part ?? '').trim());
            return {
                name,
                price: Number(price),
                salePrice: salePrice ? Number(salePrice) : 0,
                stock: stock ? Number(stock) : 0
            };
        })
        .filter((v) => v.name && Number.isFinite(v.price) && v.price > 0);
}

async function resolveImages(entries, imagesMap, dryRun) {
    const urls = [];
    const files = [];
    for (const entry of entries.slice(0, 3)) {
        if (isImageUrl(entry)) {
            if (dryRun) { await checkImageUrl(entry); urls.push(entry); }
            else urls.push((await saveImageFromUrl(entry, 'quick-commerce/products/variants')).url);
        }
        else if (imagesMap.get(norm(entry))) files.push(imagesMap.get(norm(entry)));
        else throw makeError(`Image "${entry}" is not a URL`);
    }
    return { urls, files };
}

// Collects every problem of the row; images are saved only when the rest of the row is fine.
async function buildRowPayload(row, imagesMap, categoryIssues, pathText, existing, dryRun) {
    const issues = [...categoryIssues];
    const name = String(row.productname || row.name || '').trim();
    const oldVariants = existing?.variants || [];

    if (!pathText && !existing) issues.push('Category Path is required');

    let specs = parseSellerVariantsCell(row.variants);
    const variantCount = String(row.variants || '').split(';').filter((c) => c.trim()).length;
    if (specs.length !== variantCount) issues.push('Variants format is Name:Price:SalePrice:Stock;... (price above 0)');
    const rowImages = splitImageList(row.imageurls || row.imageurl || row.images);
    let imageGroups = String(row.variantimageurls || row.variantimages || '').split('|').map(splitImageList);

    if (!row.variants) {
        const old = oldVariants[0];
        if (oldVariants.length > 1) {
            if (row.price || row.saleprice || row.stock) issues.push('This product has several variants: fill the Variants column');
            specs = oldVariants.map((v) => ({ name: v.name, price: v.price, salePrice: v.salePrice, stock: v.stock }));
        } else {
            const price = row.price ? Number(row.price) : Number(old?.price);
            if (!Number.isFinite(price) || price <= 0) issues.push(row.price ? `Price "${row.price}" must be a number above 0` : 'Price is required when no Variants are given');
            specs = [{
                name: row.variantlabel || old?.name || 'Default',
                price,
                salePrice: row.saleprice ? Number(row.saleprice) : Number(old?.salePrice || 0),
                stock: row.stock ? Number(row.stock) : Number(old?.stock || 0),
            }];
        }
        imageGroups = [rowImages];
    }

    if (specs.length > 5) issues.push('Maximum 5 variants allowed per product');
    specs.forEach((spec, index) => {
        if (spec.salePrice > spec.price) issues.push(`Variant "${spec.name}": sale price is higher than price`);
        if (!(spec.stock >= 0)) issues.push(`Variant "${spec.name}": stock must be a number, 0 or more`);
        if (spec.salePrice && !Number.isFinite(spec.salePrice)) issues.push(`Variant "${spec.name}": sale price must be a number`);
        const hasImage = imageGroups[index]?.length || (index === 0 && rowImages.length)
            || oldVariants.find((v) => norm(v.name) === norm(spec.name))?.images?.length;
        if (!hasImage) issues.push(`Variant "${spec.name}": an image URL is required`);
    });
    if (issues.length && !dryRun) throw makeError(issues.join(' | '));

    const files = {};
    const variants = [];
    for (const [index, spec] of specs.entries()) {
        const old = oldVariants.find((v) => norm(v.name) === norm(spec.name));
        const given = imageGroups[index]?.length ? imageGroups[index] : (index === 0 ? rowImages : []);
        let resolved = { urls: [], files: [] };
        try {
            resolved = await resolveImages(given, imagesMap, dryRun);
        } catch (err) {
            issues.push(err.message);
        }
        const { urls, files: uploads } = resolved;
        if (uploads.length) files[`variantImages_${index}`] = uploads;
        const images = given.length ? urls : [...(old?.images || [])];
        variants.push({ ...spec, images, ...(old?.sku ? { sku: old.sku } : {}) });
    }

    if (issues.length) throw makeError(issues.join(' | '));

    const body = { name, variants: JSON.stringify(variants) };
    // Left out when blank so an existing product keeps its value.
    if (row.description) body.description = row.description;
    if (row.brand) body.brand = row.brand;
    if (row.tags) body.tags = row.tags;
    body.status = existing?.status || 'active';

    return { body, files };
}

/** Run the same controller the panel's single add/edit form uses. */
async function runController(controller, req) {
    let statusCode = 200;
    let payload = null;
    const res = {
        status(code) { statusCode = code; return this; },
        json(data) { payload = data; return this; }
    };
    await controller(req, res);
    if (statusCode >= 400 || payload?.success === false) {
        throw new Error(payload?.message || 'Failed to save product');
    }
    return payload.result;
}

// "Header > Category > Subcategory" dropdown; the older three-column sheet still works.
const pathOf = (row) => row.categorypath
    || [row.headercategory || row.header, row.category, row.subcategory].filter(Boolean).join('>');

/** Admin common template: the row's "Seller ID" picks the seller. */
async function resolveSellerTarget(row, cache) {
    const id = String(row.sellerid || '').trim();
    if (!id) throw makeError('Seller ID is required');
    const key = id.toLowerCase();
    if (!cache.has(key)) {
        const seller = isPublicCode(id, 'SELL')
            ? await Seller.findOne({ publicCode: normalizePublicCode(id) }).select('shopName name').lean()
            : /^[a-f\d]{24}$/i.test(id) ? await Seller.findById(id).select('shopName name').lean() : null;
        cache.set(key, seller ? { id: String(seller._id), label: seller.shopName || seller.name || '' } : null);
    }
    if (!cache.get(key)) throw makeError(`Seller ID "${id}" not found`);
    return cache.get(key);
}

export async function bulkCreateSellerProducts({ rows, imagesMap, sellerId: fixedSellerId, dryRun = false, isAdmin = false, onProgress }) {
    const ok = [];
    const created = [];
    const updated = [];
    const deleted = [];
    const sellerCache = new Map();
    const failed = [];
    const preview = [];
    const newCategories = new Set();
    const docs = await QuickCategory.find({}).select('name type parentId isActive status approvalStatus').lean();
    const allPaths = rows.map(pathOf).filter(Boolean);

    let rowsDone = 0;
    for (const row of rows) {
        onProgress?.(rowsDone++);
        const name = String(row.productname || row.name || '').trim();
        const pathText = pathOf(row);
        const view = {
            row: row.rowNumber, name, category: pathText, newCategory: false,
            price: row.variants || row.saleprice || row.price || '', stock: row.stock || '',
            image: splitImageList(row.imageurls || row.imageurl || row.images)[0] || '',
            action: 'error', errors: [],
        };
        preview.push(view);
        try {
            // The logged-in seller (or the seller the admin selected) always wins over any Seller ID typed in the file.
            const target = fixedSellerId ? { id: fixedSellerId } : await resolveSellerTarget(row, sellerCache);
            const sellerId = target.id;
            if (target.label) view.seller = target.label;
            const productId = String(row.productid || '').trim();
            // Action = Delete removes one existing product; it needs the Product ID, a name match is never enough.
            if (norm(row.action) === 'delete') {
                const found = /^[a-f\d]{24}$/i.test(productId) ? await SellerProduct.findOne({ _id: productId, sellerId }).lean() : null;
                if (!productId) throw makeError('Product ID is required to delete a product (use "Download existing items")');
                if (!found) throw makeError(`Product ID "${productId}" not found for this seller`);
                view.action = 'delete';
                view.name = name || found.name;
                if (dryRun) { ok.push({ row: row.rowNumber, name: view.name, action: 'delete' }); continue; }
                await runController(deleteSellerProductController, { user: { userId: sellerId }, params: { productId } });
                deleted.push({ row: row.rowNumber, id: productId, name: view.name });
                continue;
            }
            if (!name) throw makeError('Product Name is required');
            // Product ID (from "Download existing items") wins over the name, so a row can rename its product.
            let existing;
            if (productId) {
                existing = /^[a-f\d]{24}$/i.test(productId) ? await SellerProduct.findOne({ _id: productId, sellerId }).lean() : null;
                if (!existing) throw makeError(`Product ID "${productId}" not found for this seller`);
                if (norm(name) !== norm(existing.name)
                    && await SellerProduct.exists({ sellerId, _id: { $ne: existing._id }, name: exactCi(name) })) {
                    throw makeError(`Another product is already named "${name}"`);
                }
            } else {
                existing = await SellerProduct.findOne({ sellerId, name: exactCi(name) }).lean();
            }
            const path = pathText ? resolvePath(pathText, docs, allPaths) : { issues: [], found: [], missing: [] };
            const { body, files } = await buildRowPayload(row, imagesMap, path.issues, pathText, existing, dryRun);
            const waiting = path.missing.length > 0 || path.found.some((d) => !isSelectable(d));
            view.newCategory = waiting;
            view.action = existing ? 'update' : 'create';
            if (dryRun) {
                if (path.missing.length) newCategories.add(pathText);
                ok.push({ row: row.rowNumber, name, action: existing ? 'update' : 'create' });
                continue;
            }
            if (path.missing.length) {
                await createCategories(path.found, path.missing, docs, isAdmin);
                newCategories.add(pathText);
            }
            Object.assign(body, idsOf(path.found));
            const hold = path.found.some((d) => !isSelectable(d));
            const req = { body, files, user: { userId: sellerId }, allowPendingCategory: hold, holdForCategory: hold };
            const result = existing
                ? await runController(updateSellerProductController, { ...req, params: { productId: String(existing._id) } })
                : await runController(createSellerProductController, req);
            (existing ? updated : created).push({ row: row.rowNumber, id: String(result._id || result.id), name: result.name || name });
        } catch (err) {
            const reason = err?.message || 'Failed to save this product';
            failed.push({ row: row.rowNumber, name, reason });
            Object.assign(view, { action: 'error', errors: reason.split(' | ') });
        }
    }

    if (!dryRun && newCategories.size) {
        clearContentCache();
        if (!isAdmin) {
            const { notifyAdminsSafely } = await import('../../../../core/notifications/firebase.service.js');
            void notifyAdminsSafely({
                title: 'New category approval request',
                body: `Seller bulk upload added categories for approval: ${[...newCategories].join(', ')}`,
                data: { type: 'approval_request', subType: 'quick_category' },
            });
        }
    }

    return { dryRun, ok, created, updated, deleted, failed, rows: preview, newCategories: [...newCategories], totalRows: rows.length };
}

export async function generateSellerTemplateBuffer(sellerId, { withItems = false, admin = false } = {}) {
    const seller = sellerId ? await Seller.findById(sellerId).select('shopName name publicCode').lean() : null;
    if (sellerId && !seller) throw makeError('Seller not found');
    const shopName = seller?.shopName || seller?.name || '';
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(sheetName(shopName, 'Products'));

    // Admin common template (no seller picked): Seller ID picks the seller of each row. An admin export carries it prefilled.
    const withSellerId = admin && (!sellerId || withItems);
    const headers = [
        ...(withSellerId ? ['Seller ID'] : []),
        'Product Name', 'Description', 'Brand', 'Category Path', 'Tags',
        'Price', 'Sale Price', 'Stock', 'Variant Label', 'Image URLs',
        'Variants', 'Variant Image URLs',
        ...(withItems ? ['Action', 'Product ID'] : []),
    ];
    sheet.addRow(headers);
    sheet.getRow(1).font = { bold: true };
    headers.forEach((header, i) => { sheet.getColumn(i + 1).width = /URL|Path/.test(header) ? 60 : 22; });

    const notes = workbook.addWorksheet('Instructions');
    [
        ...(seller ? [`Store: ${shopName}`] : admin ? ['Seller ID: copy it (like SELL305177) from the "Sellers" sheet of this file. Each row is added to the seller of its ID, so one file can hold many sellers.'] : []),
        'Fill one row per product on the first sheet. The grey rows that start with EXAMPLE - only show how to fill; they are skipped on upload, so leave or delete them.',
        'Category Path: pick from the dropdown, or type Header > New Category > New Subcategory. A new category added by a seller goes to admin for approval; the header must already exist.',
        'Either fill Price / Stock / Image URLs (single product) OR Variants (several sizes/packs).',
        'Image URLs: direct http/https links (jpg, jpeg, png, webp, gif), up to 3, separated by commas.',
        'Variants: Name:Price:SalePrice:Stock separated by ; e.g. Small:100:90:20;Large:150:140:10 (SalePrice may be blank).',
        'Variant Image URLs: one group per variant separated by |, in the same order as Variants.',
        'A product with the same name is updated; blank cells keep the current value.',
        `Maximum ${MAX_BULK_ROWS} rows per file.`,
    ].forEach((line) => notes.addRow([line]));
    notes.getColumn(1).width = 110;

    if (withItems) {
        notes.addRow(['This file holds the current products. Change any cell and upload it back; blank cells keep the current value.']);
        notes.addRow(['Product ID (last column) must stay as it is: it is how each row finds its product. You may rename a product by editing Product Name.']);
        notes.addRow(['Delete the whole row to skip a product; a row without Product ID is added as a new product (or matched by name).']);
        notes.addRow(['To remove a product, choose Delete in its Action cell. It needs the Product ID, and the file check shows it before anything is deleted.']);
        const products = await SellerProduct.find({ sellerId }).sort({ name: 1 }).limit(MAX_BULK_ROWS).lean();
        const cats = await QuickCategory.find({ _id: { $in: products.flatMap((p) => [p.headerId, p.categoryId, p.subcategoryId]).filter(Boolean) } }).select('name').lean();
        const catName = new Map(cats.map((c) => [String(c._id), c.name]));
        for (const p of products) {
            const vs = p.variants || [];
            const multi = vs.length > 1;
            // Older products keep price / stock / image on the product itself, with no variants.
            const one = vs[0] || { price: p.price, salePrice: p.salePrice, stock: p.stock };
            const cell = (v) => [v.name, v.price, v.salePrice || '', v.stock ?? 0].join(':');
            sheet.addRow([
                ...(withSellerId ? [seller?.publicCode || String(sellerId)] : []),
                p.name, p.description || '', p.brand || '',
                [p.headerId, p.categoryId, p.subcategoryId].filter(Boolean).map((id) => catName.get(String(id))).filter(Boolean).join(' > '),
                (p.tags || []).join(', '),
                multi ? '' : one.price ?? '', multi ? '' : one.salePrice || '', multi ? '' : one.stock ?? '', multi ? '' : (one.name === 'Default' ? '' : one.name || ''),
                multi ? '' : (one.images?.length ? one.images : [p.mainImage || p.image, ...(p.galleryImages || p.images || [])].filter(Boolean)).join(', '),
                multi ? vs.map(cell).join(';') : '',
                multi ? vs.map((v) => (v.images || []).join(',')).join('|') : '',
                '',
                String(p._id),
            ]);
        }
        sheet.getColumn(headers.length).width = 28;
    }
    const categoryPaths = [...(await listCategoryPaths()).values()].map((p) => p.label);
    addDropdown(workbook, sheet, headers.indexOf('Category Path') + 1, categoryPaths, { allowOther: true });
    if (withItems) addDropdown(workbook, sheet, headers.indexOf('Action') + 1, ['Delete']);
    if (admin && !sellerId) {
        // shortcut: lists the first 5000 sellers, an admin with more can still copy an id from the seller page.
        const list = workbook.addWorksheet('Sellers');
        list.addRow(['Seller ID', 'Shop Name']);
        list.getRow(1).font = { bold: true };
        list.getColumn(1).width = 28;
        list.getColumn(2).width = 40;
        // A seller who only logged in (draft) has no shop name yet: show the phone so the row can still be recognised.
        (await Seller.find({ accountStatus: { $ne: 'deleted' } }).select('shopName name phone approvalStatus publicCode').sort({ shopName: 1 }).limit(5000).lean())
            .sort((a, b) => !(a.shopName || a.name) - !(b.shopName || b.name)) // named shops first, drafts last
            .forEach((x) => list.addRow([x.publicCode || String(x._id), x.shopName || x.name || `${x.phone || 'No name'} (onboarding not finished)`]));
    }
    const sampleSeller = workbook.getWorksheet('Sellers')?.getRow(2).getCell(1).value || '';
    const path = categoryPaths[0] || 'Header > Category > Subcategory';
    const exampleRows = [
        { 'Product Name': 'Basmati Rice 5kg', 'Description': 'Long grain rice', 'Brand': 'Daawat', 'Category Path': path, 'Tags': 'rice, grocery', 'Price': 650, 'Sale Price': 599, 'Stock': 40, 'Image URLs': 'https://example.com/rice.jpg' },
        { 'Product Name': 'Milk', 'Category Path': path, 'Variants': 'Half litre:30:28:100;1 litre:58:55:80', 'Variant Image URLs': 'https://example.com/milk-half.jpg|https://example.com/milk-1l.jpg' },
    ];
    // Grey "EXAMPLE - " rows show how to fill the sheet; the importer skips them, so they can stay or be deleted.
    if (!withItems) {
        exampleRows.forEach((values, i) => {
            const row = sheet.getRow(i + 2);
            headers.forEach((h, c) => {
                row.getCell(c + 1).value = h === 'Seller ID' ? sampleSeller : h === 'Product Name' ? `EXAMPLE - ${values[h]}` : values[h] ?? '';
            });
            row.font = { italic: true, color: { argb: 'FF808080' } };
        });
    }
    if (seller) markTemplateOwner(workbook, sellerId, shopName);

    return workbook.xlsx.writeBuffer();
}
