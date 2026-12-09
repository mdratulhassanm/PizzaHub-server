import { ObjectId, UUID } from "mongodb";

import { client } from "../../config/db.js";
import { env } from "../../config/env.js";
import { getVendorSettings } from "../operations/operations.routes.js";
import { DELIVERY_FEE, FREE_DELIVERY_THRESHOLD } from "../commerce/commerce.catalog.js";

import type {
  CustomerOrder,
  Order,
  OrderStatus,
  OrderMenuItemInfo,
  OrderVendorInfo,
  OrderCustomerInfo,
  VendorOrder,
} from "./order.interface.js";

import type { CreateOrderInput } from "./order.validation.js";

// DATABASE DOCUMENT TYPES

interface OrderDocument extends Omit<Order, "_id"> {
  _id?: ObjectId;
  activeOrderKey?: string;
}

interface MenuItemDocument {
  _id: ObjectId;
  vendorId: string;
  itemName: string;
  status: string;
  isActive?: boolean;
  category: string;
  price: number;
  location: string;
  images: string[];
}

interface UserDocument {
  _id: UUID;
  role?: string;
  isBlocked?: boolean;
  name?: string;
  email?: string;
  image?: string | null;
  businessName?: string;
  subscriptionPlan?: string;
  subscriptionExpiresAt?: Date;
}

interface OrderMenuItemLookup {
  _id: ObjectId;
  itemName: string;
  category: string;
  price: number;
  location: string;
  images: string[];
}

interface OrderLookupDocument extends OrderDocument {
  menuItem?: OrderMenuItemLookup | null;
}

// CUSTOM ERROR

export class OrderServiceError extends Error {
  constructor(
    message: string,
    public statusCode: 400 | 403 | 404 | 409,
  ) {
    super(message);
    this.name = "OrderServiceError";
  }
}

// DATABASE COLLECTIONS

const orderCollection = () =>
  client.db(env.DB_NAME)
    .collection<OrderDocument>("orders");

const menuCollection = () =>
  client.db(env.DB_NAME)
    .collection<MenuItemDocument>("menuItems");

const usersCollection = () =>
  client.db(env.DB_NAME)
    .collection<UserDocument>("user");

// ORDER INDEXES

export const ensureOrderIndexes = async (): Promise<void> => {
  await orderCollection().createIndex(
    { activeOrderKey: 1 },
    {
      unique: true,
      sparse: true,
      name: "unique_active_order_key",
    },
  );
};

// HELPER FUNCTIONS

const formatOrder = (order: OrderDocument): Order => ({
  _id: order._id?.toString(),
  itemId: order.itemId,
  vendorId: order.vendorId,
  customerId: order.customerId,
  deliveryDate: order.deliveryDate,
  deliveryAddress: order.deliveryAddress,
  message: order.message,
  status: order.status,
  createdAt: order.createdAt,
  itemSnapshot: order.itemSnapshot,
  items: order.items,
  totalQuantity: order.totalQuantity,
  currency: order.currency,
  subtotal: order.subtotal,
  total: order.total,
  discount: order.discount,
  couponCode: order.couponCode,
  deliveryFee: order.deliveryFee,
  redeemPoints: order.redeemPoints,
  earnedPoints: order.earnedPoints,
  estimatedMinutes: order.estimatedMinutes,
  updatedAt: order.updatedAt,
  statusHistory: order.statusHistory,
});

const getBangladeshToday = (): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const getValidUUID = (value: string): UUID | null => {
  try {
    return new UUID(value);
  } catch {
    return null;
  }
};

const formatMenuItemInfo = (
  item?: OrderMenuItemLookup | null,
): OrderMenuItemInfo | null => {
  if (!item) {
    return null;
  }

  return {
    _id: item._id.toString(),
    itemName: item.itemName,
    category: item.category,
    price: item.price,
    location: item.location,
    images: item.images ?? [],
  };
};

// Resolve original menu information

const resolveMenuItem = (
  order: OrderLookupDocument,
): OrderMenuItemInfo | null => {
  return order.itemSnapshot ??
    formatMenuItemInfo(order.menuItem);
};

// Identify where menu information came from

const resolveMenuItemSource = (
  order: OrderLookupDocument,
): "snapshot" | "current-menu" | "unavailable" => {
  if (order.itemSnapshot) {
    return "snapshot";
  }

  if (order.menuItem) {
    return "current-menu";
  }

  return "unavailable";
};

// MENU LOOKUP PIPELINE

const getOrderMenuLookupPipeline = () => [
  {
    $lookup: {
      from: "menuItems",

      let: {
        itemId: "$itemId",
      },

      pipeline: [
        {
          $match: {
            $expr: {
              $eq: [
                { $toString: "$_id" },
                "$$itemId",
              ],
            },
          },
        },
        {
          $project: {
            itemName: 1,
            category: 1,
            price: 1,
            location: 1,
            images: 1,
          },
        },
      ],

      as: "menuItem",
    },
  },
  {
    $unwind: {
      path: "$menuItem",
      preserveNullAndEmptyArrays: true,
    },
  },
];

// ==========================================
// CREATE CUSTOMER ORDER
// ==========================================

export const createOrder = async (
  customerId: string,
  data: CreateOrderInput,
): Promise<Order> => {
  if (!ObjectId.isValid(data.itemId)) {
    throw new OrderServiceError(
      "Invalid menu item ID.",
      400,
    );
  }

  const itemId = new ObjectId(
    data.itemId,
  ).toHexString();

  const customerUUID = getValidUUID(customerId);

  if (!customerUUID) {
    throw new OrderServiceError(
      "Invalid customer account.",
      400,
    );
  }

  const customer = await usersCollection().findOne({
    _id: customerUUID,
  });

  if (!customer || customer.role !== "customer") {
    throw new OrderServiceError(
      "Customer account not found.",
      404,
    );
  }

  if (customer.isBlocked) {
    throw new OrderServiceError(
      "Blocked customers cannot place orders.",
      403,
    );
  }

  const menuItem = await menuCollection().findOne({
    _id: new ObjectId(itemId),
    status: "approved",
    isActive: { $ne: false },
  });

  if (!menuItem) {
    throw new OrderServiceError(
      "This menu item is not available for ordering.",
      404,
    );
  }

  if (menuItem.vendorId === customerId) {
    throw new OrderServiceError(
      "You cannot order your own menu items.",
      403,
    );
  }

  if (
    !Number.isFinite(menuItem.price) ||
    menuItem.price <= 0
  ) {
    throw new OrderServiceError(
      "This menu item has an invalid price.",
      400,
    );
  }

  const vendorUUID = getValidUUID(menuItem.vendorId);

  if (!vendorUUID) {
    throw new OrderServiceError(
      "This restaurant is currently unavailable.",
      404,
    );
  }

  const vendor = await usersCollection().findOne({
    _id: vendorUUID,
  });

  if (
    !vendor ||
    vendor.role !== "vendor" ||
    vendor.isBlocked
  ) {
    throw new OrderServiceError(
      "This restaurant is currently unavailable.",
      404,
    );
  }

  const vendorSettings = await getVendorSettings(menuItem.vendorId);
  if (!vendorSettings.acceptingOrders) {
    throw new OrderServiceError("Restaurant is not accepting orders.", 409);
  }

  // DELIVERY DATE VALIDATION

  const today = getBangladeshToday();

  if (data.deliveryDate <= today) {
    throw new OrderServiceError(
      "Delivery date must be a future date. Same-day delivery is not available.",
      400,
    );
  }

  const deliveryDate = new Date(
    `${data.deliveryDate}T00:00:00.000Z`,
  );

  if (
    Number.isNaN(deliveryDate.getTime()) ||
    deliveryDate.toISOString().slice(0, 10) !==
      data.deliveryDate
  ) {
    throw new OrderServiceError(
      "Invalid delivery date.",
      400,
    );
  }

  // DUPLICATE ORDER PREVENTION

  const activeOrderKey = [
    customerId,
    itemId,
    data.deliveryDate,
  ].join(":");

  const dateEnd = new Date(deliveryDate);

  dateEnd.setUTCDate(dateEnd.getUTCDate() + 1);

  const existingOrder = await orderCollection().findOne({
    customerId,
    itemId,

    deliveryDate: {
      $gte: deliveryDate,
      $lt: dateEnd,
    },

    status: {
      $in: ["pending", "accepted"],
    },
  });

  if (existingOrder) {
    throw new OrderServiceError(
      "You already have an active order for this item on the selected delivery date.",
      409,
    );
  }

  // STORE ORIGINAL FOOD INFORMATION

  const itemSnapshot: OrderMenuItemInfo = {
    _id: itemId,
    itemName: menuItem.itemName,
    category: menuItem.category,
    price: menuItem.price,
    location: menuItem.location,
    images: [...(menuItem.images ?? [])],
  };

  const newOrder: OrderDocument = {
    itemId,
    vendorId: menuItem.vendorId,
    customerId,
    deliveryDate,
    deliveryAddress: data.deliveryAddress,
    message: data.message,
    status: "pending",
    activeOrderKey,
    itemSnapshot,
    items: [{
      itemId, itemName: menuItem.itemName, image: menuItem.images?.[0] ?? "",
      basePrice: menuItem.price, size: "medium", crust: "classic", extras: [],
      quantity: 1, unitPrice: menuItem.price, lineTotal: menuItem.price,
    }],
    totalQuantity: 1, currency: "BDT", subtotal: menuItem.price,
    deliveryFee: menuItem.price >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE,
    total: menuItem.price + (menuItem.price >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE),
    estimatedMinutes: vendorSettings.prepMinutes,
    createdAt: new Date(), updatedAt: new Date(),
    statusHistory: [{ status: "pending", at: new Date() }],
  };

  try {
    const result =
      await orderCollection().insertOne(newOrder);

    const savedOrder =
      await orderCollection().findOne({
        _id: result.insertedId,
      });

    if (!savedOrder) {
      throw new OrderServiceError(
        "Failed to create order.",
        409,
      );
    }

    return formatOrder(savedOrder);

  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new OrderServiceError(
        "You already have an active order for this item on the selected delivery date.",
        409,
      );
    }

    throw error;
  }
};

// ==========================================
// GET CUSTOMER ORDERS
// ==========================================

export const getCustomerOrders = async (
  customerId: string,
): Promise<CustomerOrder[]> => {
  const orders = await orderCollection()
    .aggregate<OrderLookupDocument>([
      {
        $match: { customerId },
      },
      {
        $sort: { createdAt: -1 },
      },
      ...getOrderMenuLookupPipeline(),
    ])
    .toArray();

  const vendorUUIDs = orders
    .map((order) => getValidUUID(order.vendorId))
    .filter((id): id is UUID => id !== null);

  const uniqueVendorUUIDs = [
    ...new Map(
      vendorUUIDs.map((id) => [
        id.toString(),
        id,
      ]),
    ).values(),
  ];

  const vendors =
    uniqueVendorUUIDs.length > 0
      ? await usersCollection()
          .find({
            _id: {
              $in: uniqueVendorUUIDs,
            },
          })
          .toArray()
      : [];

  const vendorMap = new Map<string, OrderVendorInfo>(
    vendors.map((vendor) => [
      vendor._id.toString(),
      {
        _id: vendor._id.toString(),
        name: vendor.name ?? "Restaurant",
        email: vendor.email ?? "",
        image: vendor.image,
        businessName: vendor.businessName,
      },
    ]),
  );

  return orders.map<CustomerOrder>((order) => ({
    ...formatOrder(order),

    menuItem: resolveMenuItem(order),

    menuItemSource: resolveMenuItemSource(order),

    vendor: vendorMap.get(order.vendorId) ?? null,
  }));
};

// ==========================================
// GET VENDOR ORDERS
// ==========================================

export const getVendorOrders = async (
  vendorId: string,
): Promise<VendorOrder[]> => {
  const orders = await orderCollection()
    .aggregate<OrderLookupDocument>([
      {
        $match: { vendorId },
      },
      {
        $sort: { createdAt: -1 },
      },
      ...getOrderMenuLookupPipeline(),
    ])
    .toArray();

  const customerUUIDs = orders
    .map((order) => getValidUUID(order.customerId))
    .filter((id): id is UUID => id !== null);

  const uniqueCustomerUUIDs = [
    ...new Map(
      customerUUIDs.map((id) => [
        id.toString(),
        id,
      ]),
    ).values(),
  ];

  const customers =
    uniqueCustomerUUIDs.length > 0
      ? await usersCollection()
          .find({
            _id: {
              $in: uniqueCustomerUUIDs,
            },
          })
          .toArray()
      : [];

  const customerMap =
    new Map<string, OrderCustomerInfo>(
      customers.map((customer) => [
        customer._id.toString(),
        {
          _id: customer._id.toString(),
          name: customer.name ?? "Customer",
          email: customer.email ?? "",
          image: customer.image,
        },
      ]),
    );

  return orders.map<VendorOrder>((order) => ({
    ...formatOrder(order),

    menuItem: resolveMenuItem(order),

    menuItemSource: resolveMenuItemSource(order),

    customer:
      customerMap.get(order.customerId) ?? null,
  }));
};

// ==========================================
// UPDATE VENDOR ORDER STATUS
// ==========================================

export const updateVendorOrderStatus = async (
  orderId: string, vendorId: string,
  status: Extract<OrderStatus, "accepted" | "rejected" | "preparing" | "baking" | "out_for_delivery" | "delivered">,
): Promise<Order | null> => {
  if (!ObjectId.isValid(orderId)) return null;
  const previous: Record<string, OrderStatus> = {
    accepted: "pending", rejected: "pending", preparing: "accepted",
    baking: "preparing", out_for_delivery: "baking", delivered: "out_for_delivery",
  };
  const id = new ObjectId(orderId);
  const now = new Date();
  const session = client.startSession();
  let updatedOrder: OrderDocument | null = null;
  try {
    await session.withTransaction(async () => {
      const result = await orderCollection().findOneAndUpdate(
        { _id: id, vendorId, status: previous[status] },
        {
          $set: { status, updatedAt: now, ...(status === "delivered" ? { deliveredAt: now } : {}) },
          $push: { statusHistory: { status, at: now } },
          ...(["rejected", "delivered"].includes(status) ? { $unset: { activeOrderKey: "", ...(status === "rejected" ? { firstOrderCouponCustomerId: "" } : {}) } } : {}),
        },
        { session, returnDocument: "after" },
      );
      if (!result) {
        const exists = await orderCollection().findOne({ _id: id, vendorId }, { session });
        if (!exists) throw new OrderServiceError("Order not found.", 404);
        throw new OrderServiceError(`To mark ${status}, order must currently be ${previous[status]}.`, 409);
      }
      updatedOrder = result;
      if (status === "rejected" && (result.redeemPoints ?? 0) > 0) {
        await client.db(env.DB_NAME).collection("loyaltyWallets").updateOne(
          { customerId: result.customerId },
          { $inc: { balance: result.redeemPoints!, redeemed: -result.redeemPoints! }, $setOnInsert: { customerId: result.customerId } },
          { session, upsert: true },
        );
      }
      if (status === "delivered") {
        // Award exactly once because only out_for_delivery -> delivered is permitted.
        const points = Math.floor(Math.max(0, result.total ?? result.subtotal ?? 0) / 100);
        if (points) await client.db(env.DB_NAME).collection("loyaltyWallets").updateOne(
          { customerId: result.customerId },
          { $inc: { balance: points, earned: points }, $setOnInsert: { customerId: result.customerId } },
          { session, upsert: true },
        );
        await orderCollection().updateOne({ _id: id }, { $set: { earnedPoints: points } }, { session });
        updatedOrder = { ...result, earnedPoints: points };
      }
    });
  } finally { await session.endSession(); }
  return updatedOrder ? formatOrder(updatedOrder) : null;
};

// ==========================================
// CANCEL CUSTOMER ORDER
// ==========================================

export const cancelCustomerOrder = async (
  orderId: string, customerId: string,
): Promise<Order | null> => {
  if (!ObjectId.isValid(orderId)) return null;
  const id = new ObjectId(orderId);
  const session = client.startSession();
  let cancelled: OrderDocument | null = null;
  try {
    await session.withTransaction(async () => {
      const result = await orderCollection().findOneAndUpdate(
        { _id: id, customerId, status: "pending" },
        { $set: { status: "cancelled", updatedAt: new Date() },
          $push: { statusHistory: { status: "cancelled", at: new Date() } },
          $unset: { activeOrderKey: "", firstOrderCouponCustomerId: "" } },
        { session, returnDocument: "after" },
      );
      if (!result) {
        const exists = await orderCollection().findOne({ _id: id, customerId }, { session });
        if (!exists) throw new OrderServiceError("Order not found.", 404);
        throw new OrderServiceError("Only pending orders can be cancelled.", 409);
      }
      cancelled = result;
      if ((result.redeemPoints ?? 0) > 0) {
        await client.db(env.DB_NAME).collection("loyaltyWallets").updateOne(
          { customerId }, { $inc: { balance: result.redeemPoints!, redeemed: -result.redeemPoints! }, $setOnInsert: { customerId } }, { session, upsert: true },
        );
      }
    });
  } finally { await session.endSession(); }
  return cancelled ? formatOrder(cancelled) : null;
};

// ==========================================
// CUSTOMER DASHBOARD OVERVIEW
// ==========================================

export interface CustomerDashboardOverview {
  totalOrders: number;
  pendingOrders: number;
  acceptedOrders: number;
  rejectedOrders: number;
}

export const getCustomerDashboardOverview = async (
  customerId: string,
): Promise<CustomerDashboardOverview> => {
  const filter = { customerId };

  const [
    totalOrders,
    pendingOrders,
    acceptedOrders,
    rejectedOrders,
  ] = await Promise.all([
    orderCollection().countDocuments(filter),

    orderCollection().countDocuments({
      ...filter,
      status: "pending",
    }),

    orderCollection().countDocuments({
      ...filter,
      status: { $in: ["accepted", "preparing", "baking", "out_for_delivery"] },
    }),

    orderCollection().countDocuments({
      ...filter,
      status: "rejected",
    }),
  ]);

  return {
    totalOrders,
    pendingOrders,
    acceptedOrders,
    rejectedOrders,
  };
};