import { displayOrderHandlers } from '../../../core/displayOrder/displayOrder.js';
import { QuickCategory } from '../models/category.model.js';
import { Seller } from '../seller/models/seller.model.js';
import { SellerProduct } from '../seller/models/sellerProduct.model.js';
import { clearContentCache } from '../services/content.service.js';

// The qc_* response cache is cleared by the admin router itself on every write.
export const quickDisplayOrder = displayOrderHandlers({
    seller: {
        Model: Seller,
        scope: () => ({ approvalStatus: 'approved', isActive: true }),
        fields: 'shopName name shopInfo.shopImage',
        view: (d) => ({ name: d.shopName || d.name || 'Store', image: d.shopInfo?.shopImage || '', note: d.name || '' }),
    },
    // No parent = header categories; a header gives its categories; a category gives its subcategories.
    category: {
        Model: QuickCategory,
        scope: (parentId) => ({ ...(parentId ? { parentId } : { type: 'header' }), isActive: { $ne: false }, status: { $ne: 'inactive' } }),
        fields: 'name image type',
        view: (d) => ({ name: d.name, image: d.image || '', note: d.type }),
    },
    product: {
        Model: SellerProduct,
        scope: (sellerId) => (sellerId ? { sellerId, approvalStatus: 'approved' } : null),
        fields: 'name mainImage image variants price',
        view: (d) => ({ name: d.name, image: d.mainImage || d.image || d.variants?.[0]?.images?.[0] || '', note: d.price ? `₹${d.price}` : '' }),
    },
}, clearContentCache);
