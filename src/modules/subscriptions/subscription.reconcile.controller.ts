import type {
  Request,
  Response
} from "express";

import {
  reconcilePremiumCheckout,
  SubscriptionServiceError,
} from "./subscription.service.js";

export const reconcilePremiumCheckoutController = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const vendorId = req.user?.id;

    if (!vendorId) {
      res.status(401).json({
        success: false,
        message: "Authentication required."
      });
      return;
    }

    const sessionId = req.body?.sessionId;

    if (
      sessionId !== undefined &&
      (
        typeof sessionId !== "string" ||
        !/^cs_(test|live)_[A-Za-z0-9_]+$/.test(sessionId)
      )
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid checkout session ID."
      });
      return;
    }

    const result = await reconcilePremiumCheckout(
      vendorId,
      sessionId
    );

    res.status(200).json({
      success: true,
      message: result.active
        ? "Premium subscription verified."
        : "No active paid subscription verified.",
      data: result
    });
  } catch (error) {
    console.error("Premium reconciliation failed:", error);

    if (error instanceof SubscriptionServiceError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
      return;
    }

    res.status(500).json({
      success: false,
      message:
        "Payment verification failed. Check server logs."
    });
  }
};
