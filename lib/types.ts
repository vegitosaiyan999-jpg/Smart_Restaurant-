export type StaffRole = "OWNER" | "MANAGER" | "CASHIER" | "KITCHEN";

export type OrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";
export type OrderStatus =
  | "PLACED"
  | "PREPARING"
  | "READY"
  | "SERVED"
  | "PAID"
  | "CANCELLED";
export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED";

export type StaffUserDTO = {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
  createdAt: string;
};

export type PublicSettingsDTO = {
  taxRatePercent: number;
  deliveryCharge: number;
  freeDeliveryThreshold: number | null;
  locationRadiusMeters: number;
  wifiName: string | null;
  acceptOrders: boolean;
};

export type PublicTableDTO = {
  id: string;
  name: string;
  capacity: number;
};

export type MenuItemDTO = {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string | null;
  isVegetarian: boolean;
  tags: string[];
  isAvailable: boolean;
  stockCount: number;
  lowStockThreshold: number | null;
  sortOrder: number;
  imageSize: number | null;
  imageWidth: number | null;
  imageHeight: number | null;
  categoryName?: string;
};

export type CategoryDTO = {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  itemCount?: number;
  menuItems?: MenuItemDTO[];
};

export type PublicRestaurantDTO = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  address: string;
  phone: string;
  currency: string;
  settings: PublicSettingsDTO;
  tables: PublicTableDTO[];
  categories: CategoryDTO[];
};

export type DiningTableDTO = {
  id: string;
  name: string;
  capacity: number;
  pin: string | null;
  pinVersion: number;
  status: "AVAILABLE" | "OCCUPIED";
  sortOrder: number;
  activeOrderCount: number;
  unpaidTotal: number;
};

export type OrderItemDTO = {
  id: string;
  menuItemId: string | null;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
  notes: string | null;
};

export type StatusHistoryDTO = {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorType: string;
  actorId: string | null;
  note: string | null;
  createdAt: string;
};

export type PaymentDTO = {
  id: string;
  provider: "RAZORPAY" | "CASH" | "DEMO";
  providerPaymentId: string | null;
  amount: number;
  status: PaymentStatus;
  method: string | null;
  createdAt: string;
};

export type OrderDTO = {
  id: string;
  restaurantId: string;
  orderNumber: number;
  orderType: OrderType;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  subtotal: number;
  discountAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  deliveryCharge: number;
  total: number;
  currency: string;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  tableId: string | null;
  table: { id: string; name: string } | null;
  verificationMethod: string | null;
  notes: string | null;
  placedAt: string;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  paymentMethod: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemDTO[];
  statusHistory?: StatusHistoryDTO[];
  payments?: PaymentDTO[];
  review?: { rating: number; comment: string | null; isPrivate: boolean } | null;
};

export type ReviewDTO = {
  id: string;
  orderId: string;
  orderNumber?: number;
  tableId: string | null;
  tableName?: string | null;
  rating: number;
  comment: string | null;
  customerName: string | null;
  isPrivate: boolean;
  actionTakenAt: string | null;
  actionNote: string | null;
  createdAt: string;
};

export type ServiceRequestDTO = {
  id: string;
  tableId: string | null;
  tableName: string | null;
  orderId: string | null;
  type: "WAITER" | "BILL" | "WIFI";
  note: string | null;
  status: "PENDING" | "RESOLVED";
  createdAt: string;
  resolvedAt: string | null;
};

export type DiscountResultDTO = {
  discountAmount: number;
  percent: number;
  subtotal: number;
  taxAmount: number;
  total: number;
};

export type OwnerSettingsDTO = {
  restaurant: {
    id: string;
    slug: string;
    name: string;
    tagline: string | null;
    description: string | null;
    address: string;
    phone: string;
    email: string | null;
    currency: string;
    isActive: boolean;
  };
  settings: {
    taxRatePercent: number;
    deliveryCharge: number;
    freeDeliveryThreshold: number | null;
    lowStockThreshold: number;
    latitude: number;
    longitude: number;
    locationRadiusMeters: number;
    wifiName: string | null;
    wifiPassword: string | null;
    printerIp: string | null;
    printerPort: number;
    whatsappNumber: string | null;
    ownerPinSet: boolean;
    acceptOrders: boolean;
  };
  integrations: {
    n8n: boolean;
    razorpay: boolean;
    paymentsDemo: boolean;
    cloudinary: boolean;
  };
};
