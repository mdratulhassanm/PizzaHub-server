import { Router, type Request, type Response } from "express";
import { UUID } from "mongodb";
import { z } from "zod";
import { client } from "../../config/db.js";
import { env } from "../../config/env.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { authorizeRoles } from "../../middleware/authorizeRoles.js";
import { TOPPINGS } from "../commerce/commerce.catalog.js";

const router = Router();
const db = () => client.db(env.DB_NAME);
const settingsSchema = z.object({
  acceptingOrders: z.boolean(),
  openTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  closeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  prepMinutes: z.number().int().min(10).max(180),
  unavailableExtras: z.array(z.enum(TOPPINGS.map((x) => x.id) as [string, ...string[]])).max(7),
  notice: z.string().trim().max(160),
});
export type VendorSettings = z.infer<typeof settingsSchema>;
export const DEFAULT_VENDOR_SETTINGS: VendorSettings = {
  acceptingOrders: true, openTime: "10:00", closeTime: "22:00", prepMinutes: 45,
  unavailableExtras: [], notice: "",
};
export async function getVendorSettings(vendorId: string): Promise<VendorSettings> {
  const doc = await db().collection<VendorSettings & { vendorId: string }>("vendorSettings").findOne({ vendorId });
  return {
    ...DEFAULT_VENDOR_SETTINGS,
    ...(doc ? {
      acceptingOrders: doc.acceptingOrders, openTime: doc.openTime, closeTime: doc.closeTime,
      prepMinutes: doc.prepMinutes, unavailableExtras: doc.unavailableExtras, notice: doc.notice,
    } : {}),
  };
}
router.get("/restaurants/:vendorId", async (req: Request, res: Response): Promise<void> => {
  const vendorId = String(req.params.vendorId);
  try {
    const uuid = new UUID(vendorId);
    const vendor = await db().collection<{ _id: UUID; role?: string; isBlocked?: boolean }>("user").findOne({ _id: uuid, role: "vendor", isBlocked: { $ne: true } });
    if (!vendor) { res.status(404).json({ success: false, message: "Restaurant not found." }); return; }
    res.json({ success: true, data: await getVendorSettings(vendorId) });
  } catch { res.status(400).json({ success: false, message: "Invalid restaurant ID." }); }
});
router.get("/vendor", verifyToken, authorizeRoles("vendor"), async (req: Request, res: Response): Promise<void> => {
  try { res.json({ success: true, data: await getVendorSettings(req.user!.id) }); }
  catch { res.status(500).json({ success: false, message: "Unable to load restaurant settings." }); }
});
router.patch("/vendor", verifyToken, authorizeRoles("vendor"), async (req: Request, res: Response): Promise<void> => {
  const data = settingsSchema.safeParse(req.body);
  if (!data.success) { res.status(400).json({ success: false, message: "Invalid restaurant settings." }); return; }
  try {
    await db().collection("vendorSettings").updateOne({ vendorId: req.user!.id }, {
      $set: { ...data.data, updatedAt: new Date() }, $setOnInsert: { vendorId: req.user!.id },
    }, { upsert: true });
    res.json({ success: true, data: data.data });
  } catch { res.status(500).json({ success: false, message: "Could not save restaurant settings." }); }
});
router.get("/vendor/analytics", verifyToken, authorizeRoles("vendor"), async (req: Request, res: Response): Promise<void> => {
  try {
    const [summary, bestSellers] = await Promise.all([
      db().collection("orders").aggregate<{
        total: number; delivered: number; pending: number; revenue: number; pizzas: number;
      }>([
        { $match: { vendorId: req.user!.id } },
        { $group: { _id: null, total: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
          revenue: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, { $ifNull: ["$total", 0] }, 0] } },
          pizzas: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, { $ifNull: ["$totalQuantity", 1] }, 0] } },
        } },
      ]).toArray(),
      db().collection("orders").aggregate<{ name: string; sold: number }>([
        { $match: { vendorId: req.user!.id, status: "delivered" } },
        { $project: { items: { $ifNull: ["$items", [{ itemName: "$itemSnapshot.itemName", quantity: 1 }] ] } } },
        { $unwind: "$items" },
        { $group: { _id: "$items.itemName", sold: { $sum: "$items.quantity" } } },
        { $sort: { sold: -1 } }, { $limit: 5 }, { $project: { _id: 0, name: "$_id", sold: 1 } },
      ]).toArray(),
    ]);
    res.json({ success: true, data: { summary: summary[0] ?? { total: 0, delivered: 0, pending: 0, revenue: 0, pizzas: 0 }, bestSellers } });
  } catch (error) { console.error(error); res.status(500).json({ success: false, message: "Could not load analytics." }); }
});
export async function ensureOperationsIndexes() {
  await db().collection("vendorSettings").createIndex({ vendorId: 1 }, { unique: true });
}
export default router;
