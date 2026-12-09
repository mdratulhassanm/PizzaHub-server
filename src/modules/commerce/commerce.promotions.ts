import { z } from "zod";
import { client } from "../../config/db.js";
import { env } from "../../config/env.js";
import { DELIVERY_FEE } from "./commerce.catalog.js";

export const promoSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,18}$/),
  kind: z.enum(["percent", "fixed", "bogo", "delivery"]),
  value: z.number().int().min(0).max(1000),
  minSubtotal: z.number().int().min(0).max(50000),
  maxDiscount: z.number().int().min(0).max(5000),
  firstOrderOnly: z.boolean(),
  active: z.boolean(),
});
export type Promo = z.infer<typeof promoSchema>;
export const DEFAULT_PROMOS: Promo[] = [
  { code: "WELCOME10", kind: "percent", value: 10, minSubtotal: 500, maxDiscount: 150, firstOrderOnly: true, active: true },
  { code: "FAMILY15", kind: "percent", value: 15, minSubtotal: 1600, maxDiscount: 250, firstOrderOnly: false, active: true },
  { code: "BOGO", kind: "bogo", value: 0, minSubtotal: 0, maxDiscount: 800, firstOrderOnly: false, active: true },
  { code: "FREESHIP", kind: "delivery", value: 0, minSubtotal: 600, maxDiscount: DELIVERY_FEE, firstOrderOnly: false, active: true },
];
const promos = () => client.db(env.DB_NAME).collection<Promo>("promotions");
export async function loadPromo(code: string): Promise<Promo | null> {
  const normalized = code.trim().toUpperCase();
  const found = await promos().findOne({ code: normalized });
  return found ?? DEFAULT_PROMOS.find((x) => x.code === normalized) ?? null;
}
export async function listPromos(): Promise<Promo[]> {
  const overrides = await promos().find({}).toArray();
  const map = new Map(DEFAULT_PROMOS.map((x) => [x.code, x]));
  overrides.forEach((x) => map.set(x.code, x));
  return [...map.values()];
}
export async function savePromo(promo: Promo) {
  await promos().updateOne({ code: promo.code }, { $set: promo }, { upsert: true });
}
export async function ensurePromoIndexes() {
  await promos().createIndex({ code: 1 }, { unique: true });
}
export function calculatePromo(
  promo: Promo, subtotal: number, lineBases: { basePerUnit: number; quantity: number }[],
  isFirstOrder: boolean, deliveryFee: number,
): { discount: number; deliveryDiscount: number } {
  if (!promo.active) throw new Error("This coupon is inactive.");
  if (subtotal < promo.minSubtotal) throw new Error(`Minimum order for ${promo.code} is ৳${promo.minSubtotal}.`);
  if (promo.firstOrderOnly && !isFirstOrder) throw new Error("This coupon is for your first order only.");
  if (promo.kind === "delivery") return { discount: 0, deliveryDiscount: Math.min(deliveryFee, promo.maxDiscount) };
  if (promo.kind === "fixed") return { discount: Math.min(subtotal, promo.value, promo.maxDiscount), deliveryDiscount: 0 };
  if (promo.kind === "percent") return { discount: Math.min(subtotal, Math.floor(subtotal * promo.value / 100), promo.maxDiscount), deliveryDiscount: 0 };
  const total = lineBases.reduce((sum, line) => sum + line.quantity, 0);
  if (total < 2) throw new Error("BOGO requires at least two pizzas.");
  // For each pair, the cheaper base pizza is free. Extras/crust are NOT free.
  const amounts = lineBases.flatMap((x) => Array(x.quantity).fill(x.basePerUnit) as number[]).sort((a, b) => b - a);
  const paired = Math.floor(amounts.length / 2);
  const free = Array.from({ length: paired }, (_, i) => amounts[amounts.length - 1 - i]).reduce((a, b) => a + b, 0);
  return { discount: Math.min(subtotal, free, promo.maxDiscount), deliveryDiscount: 0 };
}
