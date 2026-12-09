import { Router, type Request, type Response } from "express";
import { ObjectId, UUID } from "mongodb";
import { z } from "zod";
import { client } from "../../config/db.js";
import { env } from "../../config/env.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { authorizeRoles } from "../../middleware/authorizeRoles.js";
import {
  TOPPINGS, PIZZA_SIZES, CRUST_OPTIONS, DELIVERY_FEE, FREE_DELIVERY_THRESHOLD,
  MAX_ITEMS_PER_ORDER, PIZZA_CATEGORIES, pizzaUnitPrice, toppingMap, sizeMap, crustMap,
} from "./commerce.catalog.js";
import { loadPromo, calculatePromo, listPromos, promoSchema, savePromo, ensurePromoIndexes } from "./commerce.promotions.js";
import { getVendorSettings } from "../operations/operations.routes.js";

const router = Router();
const db = () => client.db(env.DB_NAME);
const oid = z.string().regex(/^[\da-f]{24}$/i);
const cartLine = z.object({
  itemId: oid,
  halfItemId: oid.optional(),
  quantity: z.number().int().min(1).max(20),
  extras: z.array(z.string().min(1).max(40)).max(7).default([]),
  size: z.enum(["small", "medium", "large"]).default("medium"),
  crust: z.enum(["thin", "classic", "thick", "stuffed"]).default("classic"),
});
const checkoutSchema = z.object({
  lines: z.array(cartLine).min(1).max(30),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deliveryAddress: z.string().trim().min(5).max(300),
  message: z.string().trim().max(500).optional(),
  couponCode: z.string().trim().toUpperCase().max(18).optional(),
  redeemPoints: z.number().int().min(0).max(1000).default(0),
  clientOrderId: z.string().uuid().optional(),
});
type Checkout = z.infer<typeof checkoutSchema>;
const reviewSchema = z.object({ itemId: oid, rating: z.number().int().min(1).max(5), comment: z.string().trim().min(10).max(1000) });
const reportSchema = z.object({ reason: z.enum(["spam", "abusive", "misleading", "other"]) });
const statusSchema = z.object({ hidden: z.boolean() });
const todayDhaka = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function safeUUID(id: string): UUID | null { try { return new UUID(id); } catch { return null; } }
const fail = (res: Response, status: number, message: string) => res.status(status).json({ success: false, message });
interface Product {
  _id: ObjectId; itemName: string; price: number; vendorId: string;
  images?: string[]; location?: string; category?: string; status?: string; isActive?: boolean;
}
interface CartPriceLine {
  itemId: string; halfItemId?: string; itemName: string; halfName?: string;
  image: string; basePrice: number; halfBasePrice?: number; size: string; crust: string;
  extras: { id: string; label: string; price: number }[]; quantity: number;
  unitPrice: number; lineTotal: number; basePerUnit: number;
}
async function priceCart(input: Checkout, customerId?: string) {
  const { lines, deliveryDate } = input;
  const parsedDate = new Date(`${deliveryDate}T00:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== deliveryDate || deliveryDate <= todayDhaka()) {
    throw { code: 400, message: "Select a valid future delivery date." };
  }
  if (lines.reduce((sum, line) => sum + line.quantity, 0) > MAX_ITEMS_PER_ORDER) throw { code: 400, message: "Maximum 50 pizzas per order." };
  const variantTotals = new Map<string, number>();
  for (const line of lines) {
    const key = [line.itemId, line.halfItemId ?? "", line.size, line.crust, [...line.extras].sort().join(",")].join(":");
    const sum = (variantTotals.get(key) ?? 0) + line.quantity;
    if (sum > 20) throw { code: 400, message: "Maximum 20 pizzas per identical customization." };
    variantTotals.set(key, sum);
  }
  const ids = [...new Set(lines.flatMap((line) => [line.itemId, ...(line.halfItemId ? [line.halfItemId] : [])]).map((id) => id.toLowerCase()))];
  const products = await db().collection<Product>("menuItems").find({
    _id: { $in: ids.map((id) => new ObjectId(id)) }, status: "approved", isActive: { $ne: false },
  }).toArray();
  if (products.length !== ids.length) throw { code: 409, message: "One or more pizzas are no longer available." };
  const productMap = new Map(products.map((p) => [p._id.toHexString(), p]));
  const vendorId = String(products[0].vendorId);
  if (products.some((p) => String(p.vendorId) !== vendorId)) throw { code: 400, message: "Order from one restaurant at a time." };
  if (customerId && vendorId === customerId) throw { code: 403, message: "You cannot order your own restaurant's pizzas." };
  const vendorUUID = safeUUID(vendorId);
  const vendor = vendorUUID ? await db().collection<{ _id: UUID; role?: string; isBlocked?: boolean; name?: string }>("user").findOne({ _id: vendorUUID, role: "vendor", isBlocked: { $ne: true } }) : null;
  if (!vendor) throw { code: 409, message: "Restaurant is unavailable." };
  const settings = await getVendorSettings(vendorId);
  if (!settings.acceptingOrders) throw { code: 409, message: "Restaurant is not accepting orders right now." };
  const priced: CartPriceLine[] = [];
  for (const line of lines) {
    const first = productMap.get(line.itemId.toLowerCase());
    const half = line.halfItemId ? productMap.get(line.halfItemId.toLowerCase()) : undefined;
    if (!first || (line.halfItemId && !half)) throw { code: 409, message: "A pizza is unavailable." };
    if (!Number.isFinite(first.price) || first.price <= 0 || (half && (!Number.isFinite(half.price) || half.price <= 0))) {
      throw { code: 409, message: "A pizza has an invalid price." };
    }
    const pizza = PIZZA_CATEGORIES.includes(String(first.category));
    if (!pizza && (half || line.size !== "medium" || line.crust !== "classic" || line.extras.length)) {
      throw { code: 400, message: "Pizza customizations are only available on pizzas." };
    }
    if (half && (!pizza || !PIZZA_CATEGORIES.includes(String(half.category)))) throw { code: 400, message: "Half-and-half is available for pizzas only." };
    if ((new Set(line.extras)).size !== line.extras.length || line.extras.some((x) => !toppingMap.has(x))) {
      throw { code: 400, message: "Invalid or duplicate topping." };
    }
    if (line.extras.some((id) => settings.unavailableExtras.includes(id))) throw { code: 409, message: "A selected topping is sold out." };
    const size = sizeMap.get(line.size);
    const crust = crustMap.get(line.crust);
    if (!size || !crust) throw { code: 400, message: "Invalid size or crust." };
    const basePerUnit = Math.round(((first.price + (half?.price ?? first.price)) / 2) * size.multiplier);
    const unitPrice = pizzaUnitPrice(first.price, line.size, line.crust, line.extras, half?.price);
    priced.push({ itemId: first._id.toHexString(), halfItemId: half?._id.toHexString(),
      itemName: first.itemName, halfName: half?.itemName, image: first.images?.[0] ?? "",
      basePrice: first.price, halfBasePrice: half?.price, size: line.size, crust: line.crust,
      extras: line.extras.map((id) => { const item = toppingMap.get(id)!; return { id, label: item.label, price: item.price }; }),
      quantity: line.quantity, unitPrice, lineTotal: unitPrice * line.quantity, basePerUnit,
    });
  }
  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
  let discount = 0; let deliveryDiscount = 0; let couponCode = "";
  if (input.couponCode) {
    const promo = await loadPromo(input.couponCode);
    if (!promo) throw { code: 400, message: "Invalid coupon code." };
    const firstOrder = customerId ? await db().collection("orders").countDocuments({ customerId, status: { $nin: ["cancelled", "rejected"] } }) === 0 : false;
    try {
      const result = calculatePromo(promo, subtotal, priced.map((p) => ({ basePerUnit: p.basePerUnit, quantity: p.quantity })), firstOrder, deliveryFee);
      discount = result.discount; deliveryDiscount = result.deliveryDiscount; couponCode = promo.code;
    } catch (error) { throw { code: 400, message: error instanceof Error ? error.message : "Coupon not applicable." }; }
  }
  // Loyalty points are worth ৳1 each and can cover at most 25% of food subtotal after coupons.
  const maxRedeem = Math.floor((subtotal - discount) / 4);
  if (input.redeemPoints > maxRedeem) throw { code: 400, message: `You can redeem at most ${maxRedeem} points on this cart.` };
  const total = subtotal - discount - input.redeemPoints + deliveryFee - deliveryDiscount;
  return { vendorId, vendorSettings: settings, items: priced, subtotal, discount, couponCode,
    deliveryFee: deliveryFee - deliveryDiscount, redeemPoints: input.redeemPoints, total,
    deliveryDate: parsedDate, deliveryAddress: input.deliveryAddress, message: input.message ?? "",
    totalQuantity: priced.reduce((sum, p) => sum + p.quantity, 0),
  };
}

router.get("/extras", (_req, res) => res.json({ success: true, data: TOPPINGS, sizes: PIZZA_SIZES, crusts: CRUST_OPTIONS, currency: "BDT" }));
router.get("/config", (_req, res) => res.json({ success: true, data: {
  extras: TOPPINGS, sizes: PIZZA_SIZES, crusts: CRUST_OPTIONS,
  deliveryFee: DELIVERY_FEE, freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
} }));
router.get("/offers", async (_req, res) => {
  try { res.json({ success: true, data: (await listPromos()).filter((x) => x.active) }); }
  catch { fail(res, 500, "Could not load offers."); }
});
router.get("/pizzas/:itemId/halves", async (req: Request, res: Response): Promise<void> => {
  if (!ObjectId.isValid(String(req.params.itemId))) { fail(res, 400, "Invalid pizza ID."); return; }
  try {
    const primary = await db().collection<Product>("menuItems").findOne({ _id: new ObjectId(String(req.params.itemId)), status: "approved", isActive: { $ne: false } });
    if (!primary || !PIZZA_CATEGORIES.includes(String(primary.category))) { fail(res, 404, "Pizza unavailable."); return; }
    const options = await db().collection<Product>("menuItems").find({
      vendorId: primary.vendorId, category: { $in: PIZZA_CATEGORIES }, status: "approved", isActive: { $ne: false },
      _id: { $ne: primary._id },
    }).project({ itemName: 1, price: 1 }).toArray();
    res.json({ success: true, data: options.map((p) => ({ itemId: String(p._id), itemName: p.itemName, price: p.price })) });
  } catch { fail(res, 500, "Could not fetch other pizza halves."); }
});

router.post("/quote", verifyToken, authorizeRoles("customer"), async (req: Request, res: Response): Promise<void> => {
  const input = checkoutSchema.safeParse(req.body);
  if (!input.success) { fail(res, 400, "Invalid cart or delivery details."); return; }
  try {
    const quote = await priceCart(input.data, req.user!.id);
    const wallet = await db().collection("loyaltyWallets").findOne({ customerId: req.user!.id });
    if (quote.redeemPoints > (wallet?.balance ?? 0)) { fail(res, 400, "Not enough loyalty points."); return; }
    res.json({ success: true, data: { ...quote, vendorSettings: undefined }, walletBalance: wallet?.balance ?? 0 });
  } catch (error) { fail(res, (error as { code?: number })?.code ?? 500, (error as Error)?.message || "Could not calculate quote."); }
});

router.get("/loyalty", verifyToken, authorizeRoles("customer"), async (req: Request, res: Response): Promise<void> => {
  try {
    const wallet = await db().collection("loyaltyWallets").findOne({ customerId: req.user!.id });
    res.json({ success: true, data: { points: wallet?.balance ?? 0, earned: wallet?.earned ?? 0, redeemed: wallet?.redeemed ?? 0 } });
  } catch { fail(res, 500, "Could not load reward points."); }
});
router.post("/checkout", verifyToken, authorizeRoles("customer"), async (req: Request, res: Response): Promise<void> => {
  const input = checkoutSchema.safeParse(req.body);
  if (!input.success) { res.status(400).json({ success: false, message: "Invalid checkout data.", errors: input.error.flatten() }); return; }
  const customerId = req.user?.id;
  const customerUUID = customerId ? safeUUID(customerId) : null;
  if (!customerId || !customerUUID) { fail(res, 401, "Sign in as a customer."); return; }
  try {
    const customer = await db().collection<{ _id: UUID; role?: string; isBlocked?: boolean; name?: string }>("user").findOne({ _id: customerUUID, role: "customer", isBlocked: { $ne: true } });
    if (!customer) { fail(res, 403, "This customer account cannot order."); return; }
    if (input.data.clientOrderId) {
      const exists = await db().collection("orders").findOne({ clientOrderKey: `${customerId}:${input.data.clientOrderId}` });
      if (exists) { res.json({ success: true, message: "Order already placed.", data: { _id: String(exists._id), total: exists.total } }); return; }
    }
    const quote = await priceCart(input.data, customerId);
    const firstOrderPromotion = quote.couponCode ? (await loadPromo(quote.couponCode))?.firstOrderOnly === true : false;
    const session = client.startSession();
    let savedId: string | undefined;
    try {
      await session.withTransaction(async () => {
        if (quote.redeemPoints > 0) {
          const wallet = await db().collection("loyaltyWallets").findOneAndUpdate(
            { customerId, balance: { $gte: quote.redeemPoints } },
            { $inc: { balance: -quote.redeemPoints, redeemed: quote.redeemPoints } }, { session, returnDocument: "after" },
          );
          if (!wallet) throw { code: 409, message: "Loyalty points have changed. Refresh your cart." };
        }
        if (firstOrderPromotion) {
          const previous = await db().collection("orders").countDocuments({ customerId, status: { $nin: ["cancelled", "rejected"] } }, { session });
          if (previous > 0) throw { code: 409, message: "First-order coupon is no longer available." };
        }
        const primary = quote.items[0];
        const doc = {
          customerId, vendorId: quote.vendorId, itemId: primary.itemId,
          itemSnapshot: { _id: primary.itemId, itemName: primary.itemName, category: "Pizza", price: primary.basePrice, images: [primary.image], location: "" },
          items: quote.items, totalQuantity: quote.totalQuantity, currency: "BDT", subtotal: quote.subtotal,
          discount: quote.discount, couponCode: quote.couponCode, deliveryFee: quote.deliveryFee,
          redeemPoints: quote.redeemPoints, total: quote.total,
          deliveryDate: quote.deliveryDate, deliveryAddress: quote.deliveryAddress, message: quote.message,
          estimatedMinutes: quote.vendorSettings.prepMinutes,
          status: "pending", createdAt: new Date(), updatedAt: new Date(),
          statusHistory: [{ status: "pending", at: new Date() }],
          ...(input.data.clientOrderId ? { clientOrderKey: `${customerId}:${input.data.clientOrderId}` } : {}),
          ...(firstOrderPromotion ? { firstOrderCouponCustomerId: customerId } : {}),
        };
        const inserted = await db().collection("orders").insertOne(doc, { session });
        savedId = String(inserted.insertedId);
      });
    } finally { await session.endSession(); }
    res.status(201).json({ success: true, message: "Order created.", data: { _id: savedId, total: quote.total } });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      fail(res, 409, "This order or first-order promotion was already used. Refresh your orders."); return;
    }
    const code = (error as { code?: number })?.code;
    if (typeof code === "number" && code >= 400 && code < 500) { fail(res, code, (error as Error).message); return; }
    console.error("Checkout failed:", error); fail(res, 500, "Could not create your order.");
  }
});

router.get("/reviews/:itemId", async (req: Request, res: Response): Promise<void> => {
  const itemId = String(req.params.itemId);
  if (!ObjectId.isValid(itemId)) { fail(res, 400, "Invalid pizza ID."); return; }
  try {
    const reviews = db().collection("pizzaReviews");
    const filter = { itemId, hidden: { $ne: true } };
    const [list, aggregate] = await Promise.all([
      reviews.find(filter).sort({ updatedAt: -1 }).limit(50).project({ customerId: 0 }).toArray(),
      reviews.aggregate<{ count: number; average: number }>([
        { $match: filter }, { $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$rating" } } },
      ]).toArray(),
    ]);
    res.json({ success: true, data: list.map((r) => ({ ...r, _id: String(r._id) })),
      summary: { count: aggregate[0]?.count ?? 0, average: Number((aggregate[0]?.average ?? 0).toFixed(1)) } });
  } catch { fail(res, 500, "Could not load reviews."); }
});
router.post("/reviews", verifyToken, authorizeRoles("customer"), async (req: Request, res: Response): Promise<void> => {
  const input = reviewSchema.safeParse(req.body);
  if (!input.success) { fail(res, 400, "Invalid review. Write 10–1000 characters and select 1–5 stars."); return; }
  const customerId = req.user!.id;
  try {
    const { itemId, rating, comment } = input.data;
    const purchased = await db().collection("orders").findOne({ customerId, status: "delivered", $or: [
      { "items.itemId": itemId }, { "items.halfItemId": itemId }, { itemId },
    ] });
    if (!purchased) { fail(res, 403, "Review after a completed delivery only."); return; }
    const userId = safeUUID(customerId);
    const user = userId ? await db().collection<{ _id: UUID; role?: string; isBlocked?: boolean; name?: string }>("user").findOne({ _id: userId }) : null;
    await db().collection("pizzaReviews").updateOne({ itemId, customerId }, {
      $set: { rating, comment, updatedAt: new Date(), customerName: String(user?.name || "Verified Customer") },
      $setOnInsert: { itemId, customerId, createdAt: new Date(), verifiedPurchase: true, hidden: false },
    }, { upsert: true });
    res.json({ success: true, message: "Review saved." });
  } catch (error) { console.error(error); fail(res, 500, "Could not save review."); }
});
router.post("/reviews/:reviewId/report", verifyToken, authorizeRoles("customer", "vendor"), async (req: Request, res: Response): Promise<void> => {
  if (!ObjectId.isValid(String(req.params.reviewId))) { fail(res, 400, "Invalid review."); return; }
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) { fail(res, 400, "Select a report reason."); return; }
  try {
    const reviewId = new ObjectId(String(req.params.reviewId));
    const review = await db().collection("pizzaReviews").findOne({ _id: reviewId });
    if (!review) { fail(res, 404, "Review not found."); return; }
    if (review.customerId === req.user!.id) { fail(res, 403, "You cannot report your own review."); return; }
    await db().collection("reviewReports").updateOne({ reviewId: String(reviewId), reporterId: req.user!.id }, {
      $set: { reason: parsed.data.reason, updatedAt: new Date() },
      $setOnInsert: { reviewId: String(reviewId), reporterId: req.user!.id, createdAt: new Date() },
    }, { upsert: true });
    res.json({ success: true, message: "Report submitted for moderation." });
  } catch (error) { console.error(error); fail(res, 500, "Could not report review."); }
});
router.get("/admin/reports", verifyToken, authorizeRoles("admin"), async (_req, res) => {
  try {
    const reports = await db().collection("reviewReports").find({}).sort({ updatedAt: -1 }).limit(100).toArray();
    const reviews = await db().collection("pizzaReviews").find({
      _id: { $in: reports.map((x) => new ObjectId(String(x.reviewId))) },
    }).toArray();
    const byId = new Map(reviews.map((r) => [String(r._id), r]));
    res.json({ success: true, data: reports.map((r) => ({ ...r, _id: String(r._id), review: byId.get(String(r.reviewId)) ?? null })) });
  } catch { fail(res, 500, "Could not load reports."); }
});
router.patch("/admin/reviews/:reviewId", verifyToken, authorizeRoles("admin"), async (req: Request, res: Response): Promise<void> => {
  if (!ObjectId.isValid(String(req.params.reviewId))) { fail(res, 400, "Invalid review ID."); return; }
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) { fail(res, 400, "Invalid moderation decision."); return; }
  try {
    const updated = await db().collection("pizzaReviews").updateOne({ _id: new ObjectId(String(req.params.reviewId)) }, {
      $set: { hidden: parsed.data.hidden, moderatedAt: new Date(), moderatorId: req.user!.id },
    });
    if (!updated.matchedCount) { fail(res, 404, "Review not found."); return; }
    res.json({ success: true, message: parsed.data.hidden ? "Review hidden." : "Review restored." });
  } catch { fail(res, 500, "Could not moderate review."); }
});
router.get("/admin/coupons", verifyToken, authorizeRoles("admin"), async (_req, res) => {
  try { res.json({ success: true, data: await listPromos() }); } catch { fail(res, 500, "Could not load coupons."); }
});
router.put("/admin/coupons", verifyToken, authorizeRoles("admin"), async (req: Request, res: Response): Promise<void> => {
  const parsed = promoSchema.safeParse(req.body);
  if (!parsed.success || (parsed.data.kind === "percent" && parsed.data.value > 100)) {
    fail(res, 400, "Invalid coupon details."); return;
  }
  try { await savePromo(parsed.data); res.json({ success: true, data: parsed.data }); }
  catch { fail(res, 500, "Could not save coupon."); }
});
export async function ensureCommerceIndexes(): Promise<void> {
  await db().collection("pizzaReviews").createIndex({ itemId: 1, customerId: 1 }, { unique: true, name: "one_review_per_customer_pizza" });
  await db().collection("pizzaReviews").createIndex({ itemId: 1, updatedAt: -1 });
  await db().collection("reviewReports").createIndex({ reviewId: 1, reporterId: 1 }, { unique: true });
  await db().collection("orders").createIndex({ clientOrderKey: 1 }, { unique: true, sparse: true });
  await db().collection("orders").createIndex({ firstOrderCouponCustomerId: 1 }, { unique: true, sparse: true });
  await db().collection("loyaltyWallets").createIndex({ customerId: 1 }, { unique: true });
  await ensurePromoIndexes();
}
export default router;
