import type { Request, Response } from "express";
import { ObjectId, UUID } from "mongodb";

import { client } from "../../config/db.js";
import { env } from "../../config/env.js";

// PIZZAHUB_AVAILABILITY_V2

interface VendorDocument {
  _id: UUID;
  role?: string;
  isBlocked?: boolean;
  subscriptionPlan?: string;
  subscriptionExpiresAt?: Date | null;
}

interface MenuDocument {
  _id: ObjectId;
  vendorId: string;
  status: string;
  isActive?: boolean;
  updatedAt?: Date;
}

export const updateVendorMenuAvailabilityController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {

    try {

      if (
        !req.user?.id ||
        req.user.role !== "vendor"
      ) {
        res.status(403).json({
          success: false,
          message: "Vendor access required.",
        });
        return;
      }

      const body: unknown = req.body;

      if (
        body === null ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !("isActive" in body) ||
        typeof body.isActive !== "boolean"
      ) {
        res.status(400).json({
          success: false,
          message: "isActive must be true or false.",
        });
        return;
      }

      const isActive = body.isActive;

      const id = req.params.id as string;

      if (!ObjectId.isValid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid menu item ID.",
        });
        return;
      }

      let vendorUUID: UUID;

      try {
        vendorUUID = new UUID(req.user.id);
      } catch {
        res.status(400).json({
          success: false,
          message: "Invalid vendor account.",
        });
        return;
      }

      const db = client.db(env.DB_NAME);

      const vendors =
        db.collection<VendorDocument>("user");

      const menus =
        db.collection<MenuDocument>("menuItems");

      const vendor = await vendors.findOne({
        _id: vendorUUID,
        role: "vendor",
        isBlocked: { $ne: true },
      });

      if (!vendor) {
        res.status(403).json({
          success: false,
          message: "Vendor account unavailable.",
        });
        return;
      }

      const itemId = new ObjectId(id);

      const filter = {
        _id: itemId,
        vendorId: req.user.id,
        status: "approved",
      };

      const current = await menus.findOne(filter);

      if (!current) {
        res.status(404).json({
          success: false,
          message:
            "Approved menu item not found or access denied.",
        });
        return;
      }

      const premium =
        vendor.subscriptionPlan === "premium" &&
        vendor.subscriptionExpiresAt instanceof Date &&
        vendor.subscriptionExpiresAt.getTime() >
          Date.now();

      // Free vendors may show at most 3 items.
      // Count other available approved items.

      if (
        isActive &&
        current.isActive === false &&
        !premium
      ) {
        const activeCount = await menus.countDocuments({
          vendorId: req.user.id,
          status: "approved",
          isActive: { $ne: false },
          _id: { $ne: itemId },
        });

        if (activeCount >= 3) {
          res.status(409).json({
            success: false,
            message:
              "Free plan allows a maximum of 3 available items.",
          });
          return;
        }
      }

      // Preserve the existing approval status.

      const result = await menus.updateOne(
        filter,
        {
          $set: {
            isActive,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount !== 1) {
        res.status(409).json({
          success: false,
          message: "Menu item could not be updated.",
        });
        return;
      }

      const updated = await menus.findOne(filter);

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "Updated item not found.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: isActive
          ? "Pizza is now available."
          : "Pizza is now unavailable.",
        data: {
          ...updated,
          _id: updated._id.toString(),
        },
      });

    } catch (error) {
      console.error(
        "Vendor availability error:",
        error
      );

      res.status(500).json({
        success: false,
        message: "Failed to update availability.",
      });
    }
  };
