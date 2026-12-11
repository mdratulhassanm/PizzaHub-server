
import "dotenv/config";
import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";

import { auth } from "./config/auth.js";
import { connectDB } from "./config/db.js";
import { verifyToken } from "./middleware/verifyToken.js";
import { authorizeRoles } from "./middleware/authorizeRoles.js";

import menuRoutes from "./routes/menu.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import vendorRoutes from "./routes/vendor.routes.js";

import orderRoutes from "./modules/orders/order.routes.js";

import commerceRoutes, {
  ensureCommerceIndexes,
} from "./modules/commerce/commerce.routes.js";

import operationsRoutes, {
  ensureOperationsIndexes,
} from "./modules/operations/operations.routes.js";

import {
  ensureOrderIndexes,
} from "./modules/orders/order.service.js";

import subscriptionRoutes from "./modules/subscriptions/subscription.routes.js";

import {
  stripeWebhookController,
} from "./modules/subscriptions/subscription.webhook.controller.js";

import {
  ensureSubscriptionIndexes,
} from "./modules/subscriptions/subscription.service.js";

const app = express();

const PORT = Number(process.env.PORT) || 5000;

app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    credentials: true,
  })
);

// Initialize MongoDB once per running instance.
let initializationPromise: Promise<void> | null = null;

async function initializeDatabase(): Promise<void> {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      await connectDB();
      await Promise.all([
        ensureOrderIndexes(),
        ensureCommerceIndexes(),
        ensureOperationsIndexes(),
        ensureSubscriptionIndexes(),
      ]);

      console.log("PizzaHub database initialized.");
    })();
  }

  try {
    await initializationPromise;
  } catch (error) {
    initializationPromise = null;
    throw error;
  }
}

// Ensure database connectivity before API requests.
app.use(async (_req, res, next) => {
  try {
    await initializeDatabase();
    next();
  } catch (error) {
    console.error("Database initialization failed:", error);

    res.status(503).json({
      success: false,
      message: "Service temporarily unavailable.",
    });
  }
});

// Better Auth
app.all("/api/auth/*splat", toNodeHandler(auth));

// Stripe webhook requires raw request body.
app.post(
  "/api/subscriptions/webhook",
  express.raw({ type: "application/json" }),
  stripeWebhookController
);

app.use(express.json());

// API routes
app.use("/api/menu", menuRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/commerce", commerceRoutes);
app.use("/api/operations", operationsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/vendor", vendorRoutes);
app.use("/api/subscriptions", subscriptionRoutes);

// Authentication test
app.get("/api/protected", verifyToken, (req, res) => {
  res.status(200).json({
    success: true,
    message: "Authenticated API access granted!",
    user: req.user,
  });
});

// Role access tests
app.get(
  "/api/customer-only",
  verifyToken,
  authorizeRoles("customer"),
  (_req, res) => {
    res.json({
      success: true,
      message: "Customer access granted!",
    });
  }
);

app.get(
  "/api/vendor-only",
  verifyToken,
  authorizeRoles("vendor"),
  (_req, res) => {
    res.json({
      success: true,
      message: "Vendor access granted!",
    });
  }
);

app.get(
  "/api/admin-only",
  verifyToken,
  authorizeRoles("admin"),
  (_req, res) => {
    res.json({
      success: true,
      message: "Admin access granted!",
    });
  }
);

// Health check
app.get("/", (_req, res) => {
  res.json({
    success: true,
    message: "PizzaHub API is running!",
  });
});

// Vercel uses the exported Express application.
// Locally, start the HTTP listener.
if (!process.env.VERCEL) {
  void (async () => {
    try {
      await initializeDatabase();

      app.listen(PORT, () => {
        console.log(
          `PizzaHub server running on port ${PORT}`
        );
      });
    } catch (error) {
      console.error("Failed to start server:", error);
      process.exitCode = 1;
    }
  })();
}

export default app;
