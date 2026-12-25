import { displayOrderHandlers } from '../../../../core/displayOrder/displayOrder.js';
import { invalidateCache } from '../../../../middleware/cache.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodCategory } from '../models/category.model.js';
import { FoodItem } from '../models/food.model.js';

const url = (value) => (typeof value === 'string' ? value : value?.url || '');

export const foodDisplayOrder = displayOrderHandlers({
    restaurant: {
        Model: FoodRestaurant,
        scope: () => ({ status: 'approved' }),
        fields: 'restaurantName profileImage city area',
        view: (d) => ({ name: d.restaurantName, image: url(d.profileImage), note: d.area || d.city || '' }),
    },
    category: {
        Model: FoodCategory,
        scope: () => ({ isActive: { $ne: false }, adminDeactivated: { $ne: true }, approvalStatus: { $nin: ['pending', 'rejected'] } }),
        fields: 'name image restaurantId',
        // Admin-made (global) categories first; there are far fewer of them than restaurant ones.
        sort: { restaurantId: 1 },
        view: (d) => ({ name: d.name, image: url(d.image), note: d.restaurantId ? 'Restaurant category' : 'Admin category' }),
    },
    food: {
        Model: FoodItem,
        scope: (restaurantId) => (restaurantId ? { restaurantId, approvalStatus: 'approved' } : null),
        fields: 'name image categoryName price',
        view: (d) => ({ name: d.name, image: url(d.image), note: d.categoryName || '' }),
    },
}, () => Promise.all(['restaurants:*', 'restaurant_menu:*', 'categories:*'].map((key) => invalidateCache(key))));
