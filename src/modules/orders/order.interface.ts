export type OrderStatus =
  | "pending"
  | "accepted"
  | "preparing"
  | "baking"
  | "out_for_delivery"
  | "rejected"
  | "cancelled"
  | "delivered";

export interface OrderMenuItemInfo {
  _id: string;
  itemName: string;
  images: string[];
  category: string;
  price: number;
  location: string;
}

export interface OrderExtra {
  id: string;
  label: string;
  price: number;
}

export interface OrderLine {
  itemId: string;
  itemName: string;
  halfItemId?: string;
  halfName?: string;
  size?: string;
  crust?: string;
  image: string;
  basePrice: number;
  extras: OrderExtra[];
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Order {
  _id?: string;
  itemId: string;
  vendorId: string;
  customerId: string;
  deliveryDate: Date;
  deliveryAddress: string;
  message?: string;
  status: OrderStatus;
  createdAt: Date;

  // Multi-pizza cart orders retain their full item and topping snapshots.
  items?: OrderLine[];
  totalQuantity?: number;
  currency?: "BDT";
  subtotal?: number;
  total?: number;
  discount?: number;
  couponCode?: string;
  deliveryFee?: number;
  redeemPoints?: number;
  earnedPoints?: number;
  estimatedMinutes?: number;
  updatedAt?: Date;
  statusHistory?: { status: OrderStatus; at: Date }[];

  // Permanent information captured when ordering
  itemSnapshot?: OrderMenuItemInfo;
}

export interface OrderVendorInfo {
  _id: string;
  name: string;
  email: string;
  image?: string | null;
  businessName?: string;
}

export interface OrderCustomerInfo {
  _id: string;
  name: string;
  email: string;
  image?: string | null;
}

export interface CustomerOrder extends Order {
  menuItem: OrderMenuItemInfo | null;

  menuItemSource:
    | "snapshot"
    | "current-menu"
    | "unavailable";

  vendor: OrderVendorInfo | null;
}

export interface VendorOrder extends Order {
  menuItem: OrderMenuItemInfo | null;

  menuItemSource:
    | "snapshot"
    | "current-menu"
    | "unavailable";

  customer: OrderCustomerInfo | null;
}