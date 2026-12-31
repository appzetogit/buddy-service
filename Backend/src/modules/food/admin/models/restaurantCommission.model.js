import mongoose from 'mongoose';

const restaurantCommissionSchema = new mongoose.Schema(
    {
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required: true,
            unique: true,
            index: true
        },
        defaultCommission: {
            type: {
                type: String,
                enum: ['percentage', 'amount'],
                default: 'percentage'
            },
            value: { type: Number, default: 0 }
        },
        /** Dishes / add-ons with their own rate; a fixed amount is per piece. The rest use defaultCommission. */
        itemCommissions: {
            type: [
                {
                    _id: false,
                    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
                    type: { type: String, enum: ['percentage', 'amount'], required: true },
                    value: { type: Number, required: true, min: 0 }
                }
            ],
            default: []
        },
        notes: { type: String, trim: true, default: '' },
        status: { type: Boolean, default: true, index: true }
    },
    { collection: 'food_restaurant_commissions', timestamps: true }
);


export const FoodRestaurantCommission = mongoose.model('FoodRestaurantCommission', restaurantCommissionSchema);

