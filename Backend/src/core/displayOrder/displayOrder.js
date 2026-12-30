import mongoose from 'mongoose';

/**
 * Admin-chosen positions. Stored as `displayRank` = TOP - position index, so a plain
 * `{ displayRank: -1 }` sort lists positioned rows first and rows without a position after them,
 * in whatever order the query already used.
 */
const TOP = 1_000_000;
export const MAX_POSITIONS = 2000;

export const byRank = (a, b) => (Number(b?.displayRank) || 0) - (Number(a?.displayRank) || 0);

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

/**
 * `types[name]` = { Model, scope(parentId) -> filter, fields, view(doc) -> {name, image, note}, sort?, populate? }.
 * GET lists the rows of one scope with their position; PUT replaces the positions of that scope.
 */
export function displayOrderHandlers(types, afterSave) {
    const pick = (type, parentId) => {
        const config = types[type];
        if (!config) throw badRequest('Unknown list type');
        if (parentId && !mongoose.isValidObjectId(parentId)) throw badRequest('Invalid parent id');
        const filter = config.scope(parentId || null);
        if (!filter) throw badRequest('Select a parent first');
        return { ...config, filter };
    };
    const send = (res, error) => res.status(error.statusCode || 500).json({ success: false, message: error.message });

    return {
        async list(req, res) {
            try {
                const { Model, filter, fields, view, sort, populate } = pick(req.query.type, req.query.parentId);
                const docs = await Model.find(filter).select(`${fields} displayRank`).sort({ displayRank: -1, ...(sort || {}), createdAt: -1 }).limit(MAX_POSITIONS).populate(populate || []).lean();
                let position = 0;
                const items = docs.map((doc) => ({ id: String(doc._id), ...view(doc), position: doc.displayRank ? ++position : null }));
                return res.json({ success: true, data: { items } });
            } catch (error) {
                return send(res, error);
            }
        },
        async save(req, res) {
            try {
                const { type, parentId, ids } = req.body || {};
                const { Model, filter } = pick(type, parentId);
                if (!Array.isArray(ids) || ids.length > MAX_POSITIONS || !ids.every((id) => mongoose.isValidObjectId(id))) {
                    throw badRequest('ids must be a list of item ids');
                }
                const unique = [...new Set(ids.map(String))];
                if (unique.length && (await Model.countDocuments({ ...filter, _id: { $in: unique } })) !== unique.length) {
                    throw badRequest('Some items are not in this list any more. Reload and try again.');
                }
                // timestamps off: positioning must not look like the item was edited.
                await Model.updateMany({ ...filter, displayRank: { $gt: 0 }, _id: { $nin: unique } }, { $unset: { displayRank: 1 } }, { timestamps: false });
                if (unique.length) {
                    await Model.bulkWrite(unique.map((_id, i) => ({
                        updateOne: { filter: { _id }, update: { $set: { displayRank: TOP - i } }, timestamps: false },
                    })));
                }
                await afterSave?.(type);
                return res.json({ success: true, message: 'Positions saved', data: { count: unique.length } });
            } catch (error) {
                return send(res, error);
            }
        },
    };
}
