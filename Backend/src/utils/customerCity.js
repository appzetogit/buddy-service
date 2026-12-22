/** City shown to admin: default saved address first, else the first address that has one. */
export const customerCity = (addresses) => {
  const list = Array.isArray(addresses) ? addresses : [];
  const pick = list.find((a) => a?.isDefault && a?.city) || list.find((a) => a?.city);
  return pick ? String(pick.city).trim() : '';
};
