/** The numbers behind one membership benefit, in words. '' when it is simply free. */
export const benefitDetail = (charge, benefit = {}) => {
  if (charge === "delivery" && benefit.freeKm > 0) return `free up to ${benefit.freeKm} km, then ₹${benefit.perKm} per km`
  if (charge === "fareDiscount" && benefit.discountPercent > 0) return `${benefit.discountPercent}% cashback, up to ₹${benefit.discountMax} per trip`
  return ""
}
