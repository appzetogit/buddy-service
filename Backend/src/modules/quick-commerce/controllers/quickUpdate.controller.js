import mongoose from 'mongoose';
import { SellerProduct } from '../seller/models/sellerProduct.model.js';
import { clearContentCache } from '../services/content.service.js';

const MAX_ITEMS = 500;

/**
 * Menu Manager: change price, sale price, stock and on/off for many products in one call.
 * Products with several variants keep their prices/stock (edit those from the product form).
 * Body: { sellerId, items: [{ id, price?, salePrice?, stock?, active? }] } - only the given fields change.
 */
export async function quickUpdateProducts(req, res) {
  const { sellerId, items } = req.body || {};
  if (!mongoose.isValidObjectId(sellerId)) return res.status(400).json({ success: false, message: 'sellerId is required' });
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ success: false, message: 'No products to update' });
  if (items.length > MAX_ITEMS) return res.status(400).json({ success: false, message: `Maximum ${MAX_ITEMS} products per request` });

  let updated = 0;
  const failed = [];
  for (const it of items) {
    const id = String(it?.id || '');
    try {
      if (!mongoose.isValidObjectId(id)) throw new Error('Invalid product id');
      const product = await SellerProduct.findOne({ _id: id, sellerId });
      if (!product) throw new Error('Product not found');
      const money = ['price', 'salePrice', 'stock'].some((k) => it[k] !== undefined);
      if (money && product.variants.length > 1) throw new Error('Has several variants: edit price/stock in the product form');

      const price = it.price !== undefined ? Number(it.price) : Number(product.variants[0]?.price ?? product.price);
      const salePrice = it.salePrice !== undefined ? Number(it.salePrice || 0) : Number(product.variants[0]?.salePrice ?? product.salePrice ?? 0);
      const stock = it.stock !== undefined ? Number(it.stock) : Number(product.variants[0]?.stock ?? product.stock ?? 0);
      if (money) {
        if (!Number.isFinite(price) || price <= 0) throw new Error('Price must be a number above 0');
        if (!Number.isFinite(salePrice) || salePrice < 0 || salePrice > price) throw new Error('Sale price must be 0 or not more than price');
        if (!Number.isFinite(stock) || stock < 0) throw new Error('Stock must be 0 or more');
        Object.assign(product, { price, salePrice, stock });
        if (product.variants.length === 1) Object.assign(product.variants[0], { price, salePrice, stock });
      }
      if (it.active !== undefined) {
        product.isActive = it.active !== false;
        product.status = product.isActive ? 'active' : 'inactive';
      }
      await product.save();
      updated += 1;
    } catch (err) {
      failed.push({ id, reason: err.message });
    }
  }
  if (updated) clearContentCache();
  return res.json({ success: true, result: { updated, failed } });
}
