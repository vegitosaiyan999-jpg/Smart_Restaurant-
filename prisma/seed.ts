import "dotenv/config";
import bcrypt from "bcryptjs";
import {
  OrderType,
  PaymentProvider,
  Prisma,
  Role,
  RestaurantStatus,
  ServiceRequestType,
} from "@prisma/client";
import { db } from "../lib/db";
import { decryptPin, encryptPin, generatePin, hashPin } from "../lib/crypto";
import { atTimeIST, startOfDayISTDaysAgo } from "../lib/dates";
import { D, calculateTotals, round2 } from "../lib/money";
import { deliveryFeeFor } from "../lib/pricing";

const RESET = process.argv.includes("--reset") || process.env.SEED_RESET === "true";
const SLUG = "spice-route";

const menu = [
  {
    category: "Chef's signatures",
    description: "The dishes people come back for.",
    items: [
      {
        name: "Butter Chicken",
        description:
          "Tandoor-charred chicken simmered in a silky tomato, butter and kasuri methi gravy.",
        price: "420",
        image: "butter-chicken",
        veg: false,
        tags: ["Bestseller"],
        stock: 24,
      },
      {
        name: "Chicken Biryani",
        description:
          "Long-grain basmati layered with saffron, slow-cooked chicken and fried onions.",
        price: "360",
        image: "chicken-biryani",
        veg: false,
        tags: ["Bestseller", "Spicy"],
        stock: 18,
      },
      {
        name: "Tandoori Chicken",
        description:
          "Overnight yoghurt-and-spice marinade, finished in the clay tandoor. Half portion.",
        price: "380",
        image: "tandoori-chicken",
        veg: false,
        tags: ["Smoky"],
        stock: 12,
      },
      {
        name: "Paneer Butter Masala",
        description:
          "Soft cottage cheese cubes in a creamy tomato masala with a touch of honey.",
        price: "340",
        image: "paneer-butter-masala",
        veg: true,
        tags: ["Bestseller"],
        stock: 16,
      },
    ],
  },
  {
    category: "Vegetarian mains",
    description: "Slow gravies, big flavours — all vegetarian.",
    items: [
      {
        name: "Palak Paneer",
        description: "Velvety spinach gravy, garlic tadka and hand-pressed paneer.",
        price: "310",
        image: "palak-paneer",
        veg: true,
        tags: ["Gluten-free"],
        stock: 12,
      },
      {
        name: "Paneer Tikka Masala",
        description: "Charred paneer tikka folded into a smoky onion-tomato gravy.",
        price: "350",
        image: "paneer-tikka-masala",
        veg: true,
        tags: ["Chef's pick"],
        stock: 4,
      },
      {
        name: "Vegetable Manchurian",
        description: "Crisp vegetable dumplings tossed in a tangy Indo-Chinese garlic sauce.",
        price: "240",
        image: "veg-manchurian",
        veg: true,
        tags: ["Indo-Chinese"],
        stock: 14,
      },
      {
        name: "Masala Dosa",
        description: "Crisp rice-lentil crepe with spiced potato, coconut chutney and sambar.",
        price: "180",
        image: "masala-dosa",
        veg: true,
        tags: ["South Indian"],
        stock: 22,
      },
    ],
  },
  {
    category: "Breads & bites",
    description: "Straight from the tandoor and kadhai.",
    items: [
      {
        name: "Garlic Naan",
        description: "Blistered tandoor bread brushed with garlic butter and coriander.",
        price: "85",
        image: "garlic-naan",
        veg: true,
        tags: ["Tandoor"],
        stock: 48,
      },
      {
        name: "Punjabi Samosa",
        description: "Flaky pastry parcels filled with spiced potato and green peas. Two pieces.",
        price: "90",
        image: "samosa",
        veg: true,
        tags: ["Tea-time"],
        stock: 36,
      },
    ],
  },
  {
    category: "Sweet endings",
    description: "A little something after the last bite.",
    items: [
      {
        name: "Gulab Jamun",
        description: "Warm milk-solid dumplings soaked in cardamom and rose syrup. Two pieces.",
        price: "150",
        image: "gulab-jamun",
        veg: true,
        tags: ["House favourite"],
        stock: 20,
      },
      {
        name: "Kulfi Falooda",
        description: "Malai kulfi with rose vermicelli, basil seeds and toasted pistachio.",
        price: "190",
        image: "kulfi-falooda",
        veg: true,
        tags: ["Cold"],
        stock: 9,
      },
    ],
  },
  {
    category: "Sips",
    description: "Coolers and chai, made in-house.",
    items: [
      {
        name: "Mango Lassi",
        description: "Thick alphonso mango yoghurt shake with a pinch of cardamom.",
        price: "140",
        image: "mango-lassi",
        veg: true,
        tags: ["Chilled"],
        stock: 28,
      },
      {
        name: "Masala Chai",
        description: "Assam tea brewed with ginger, green cardamom and fresh mint.",
        price: "70",
        image: "masala-chai",
        veg: true,
        tags: ["Hot"],
        stock: 50,
      },
    ],
  },
];

async function main() {
  const existing = await db.restaurant.findUnique({ where: { slug: SLUG } });
  if (existing && !RESET) {
    console.log("Seed data already exists. Re-run with --reset to rebuild the demo restaurant.");
    return;
  }
  if (RESET) {
    await db.$executeRawUnsafe(
      'TRUNCATE TABLE "restaurants", "automation_deliveries", "super_admins", "activity_logs" RESTART IDENTITY CASCADE',
    );
    console.log("Cleared previous demo data.");
  }

  const ownerPassword = process.env.DEMO_OWNER_PASSWORD ?? "Owner@123";
  const ownerPin = process.env.DEMO_OWNER_PIN ?? "2468";

  // Platform Super Admin (separate from restaurant staff). No public signup —
  // this is the account the platform owner uses to register restaurants.
  const superAdminEmail =
    process.env.DEMO_SUPER_ADMIN_EMAIL ?? "superadmin@restaurantos.test";
  const superAdminPassword =
    process.env.DEMO_SUPER_ADMIN_PASSWORD ?? "SuperAdmin@123";
  const superAdminHash = await bcrypt.hash(superAdminPassword, 10);
  const superAdmin = await db.superAdmin.create({
    data: {
      name: "Platform Owner",
      email: superAdminEmail,
      passwordHash: superAdminHash,
    },
  });

  const [ownerHash, managerHash, cashierHash, kitchenHash, ownerPinHash] =
    await Promise.all([
      bcrypt.hash(ownerPassword, 10),
      bcrypt.hash(process.env.DEMO_MANAGER_PASSWORD ?? "Manager@123", 10),
      bcrypt.hash(process.env.DEMO_CASHIER_PASSWORD ?? "Cashier@123", 10),
      bcrypt.hash(process.env.DEMO_KITCHEN_PASSWORD ?? "Kitchen@123", 10),
      bcrypt.hash(ownerPin, 10),
    ]);

  const restaurant = await db.restaurant.create({
    data: {
      slug: SLUG,
      name: "Spice Route Kitchen",
      tagline: "Modern Indian comfort, cooked over fire.",
      description:
        "A neighbourhood kitchen serving slow-simmered curries, tandoor breads and old-school favourites — ordered straight from your table.",
      address: "12 Residency Road, Ahmedabad, Gujarat 380009",
      phone: "+91 79 4000 1200",
      email: "hello@spiceroute.example",
      ownerName: "Aarav Mehta",
      city: "Ahmedabad",
      state: "Gujarat",
      pincode: "380009",
      contractStartDate: new Date("2026-01-01T00:00:00.000Z"),
      contractExpiryDate: new Date("2027-12-31T23:59:59.000Z"),
      status: RestaurantStatus.ACTIVE,
      settings: {
        create: {
          taxRatePercent: new D("5"),
          deliveryCharge: new D("39"),
          freeDeliveryThreshold: new D("799"),
          lowStockThreshold: 5,
          latitude: 23.0225,
          longitude: 72.5714,
          locationRadiusMeters: 150,
          wifiName: "SpiceRoute_Guest",
          wifiPassword: "masala@2026",
          whatsappNumber: "919876543210",
          ownerPinHash,
          acceptOrders: true,
        },
      },
      staff: {
        create: [
          {
            name: "Aarav Mehta",
            email: "owner@spiceroute.test",
            passwordHash: ownerHash,
            role: Role.OWNER,
          },
          {
            name: "Meera Shah",
            email: "manager@spiceroute.test",
            passwordHash: managerHash,
            role: Role.MANAGER,
          },
          {
            name: "Kabir Patel",
            email: "cashier@spiceroute.test",
            passwordHash: cashierHash,
            role: Role.CASHIER,
          },
          {
            name: "Rohan Desai",
            email: "kitchen@spiceroute.test",
            passwordHash: kitchenHash,
            role: Role.KITCHEN,
          },
        ],
      },
    },
    include: { settings: true },
  });
  const settings = restaurant.settings!;

  const tableNames = [
    ["Table 1", 2],
    ["Table 2", 2],
    ["Table 3", 4],
    ["Table 4", 4],
    ["Table 5", 4],
    ["Table 6", 6],
    ["Table 7", 6],
    ["Table 8", 8],
  ] as const;
  const tables: Record<string, { id: string; name: string }> = {};
  for (let i = 0; i < tableNames.length; i++) {
    const [name, capacity] = tableNames[i]!;
    const pin = generatePin();
    const table = await db.diningTable.create({
      data: {
        restaurantId: restaurant.id,
        name,
        capacity,
        pinEncrypted: encryptPin(pin),
        pinHash: hashPin(pin, restaurant.id, 1),
        pinVersion: 1,
        sortOrder: i,
      },
    });
    tables[name] = { id: table.id, name };
  }

  const itemsByName: Record<
    string,
    { id: string; name: string; price: Prisma.Decimal }
  > = {};
  for (let c = 0; c < menu.length; c++) {
    const category = menu[c]!;
    const createdCategory = await db.category.create({
      data: {
        restaurantId: restaurant.id,
        name: category.category,
        description: category.description,
        sortOrder: c,
      },
    });
    for (let i = 0; i < category.items.length; i++) {
      const item = category.items[i]!;
      const created = await db.menuItem.create({
        data: {
          restaurantId: restaurant.id,
          categoryId: createdCategory.id,
          name: item.name,
          description: item.description,
          price: new D(item.price),
          imageUrl: `/demo/${item.image}.webp`,
          isVegetarian: item.veg,
          tags: item.tags,
          stockCount: item.stock,
          lowStockThreshold: 5,
          sortOrder: i,
        },
      });
      itemsByName[item.name] = {
        id: created.id,
        name: created.name,
        price: created.price,
      };
    }
  }

  let nextNumber = 1001;
  const combos: Array<Array<[string, number]>> = [
    [["Butter Chicken", 1], ["Garlic Naan", 2]],
    [["Chicken Biryani", 1], ["Mango Lassi", 1]],
    [["Paneer Butter Masala", 1], ["Garlic Naan", 2], ["Masala Chai", 2]],
    [["Masala Dosa", 2], ["Masala Chai", 2]],
    [["Tandoori Chicken", 1], ["Garlic Naan", 2], ["Palak Paneer", 1]],
    [["Vegetable Manchurian", 1], ["Garlic Naan", 1]],
    [["Punjabi Samosa", 2], ["Masala Chai", 2]],
    [["Chicken Biryani", 2], ["Gulab Jamun", 1], ["Mango Lassi", 2]],
    [["Paneer Tikka Masala", 1], ["Garlic Naan", 3]],
    [["Kulfi Falooda", 2], ["Masala Chai", 1]],
  ];
  const customerNames = [
    "Ananya Rao",
    "Vikram Joshi",
    "Sara Khan",
    "Dev Patel",
    "Nikhil Verma",
    "Isha Shah",
    "Rahul Nair",
    "Priya Menon",
  ];
  const orderTypes = [OrderType.DINE_IN, OrderType.TAKEAWAY, OrderType.DELIVERY];

  const placedPaidOrders: Array<{ id: string; orderNumber: number; tableId: string | null }> = [];

  async function addPaidOrder(args: {
    placedAt: Date;
    comboIndex: number;
    orderType: OrderType;
    tableName?: string;
    customerName: string;
  }) {
    const orderNumber = nextNumber++;
    const combo = combos[args.comboIndex % combos.length]!;
    const items = combo.map(([name, quantity]) => {
      const item = itemsByName[name]!;
      return {
        menuItemId: item.id,
        name: item.name,
        price: item.price,
        quantity,
        lineTotal: round2(item.price.mul(quantity)),
      };
    });
    const subtotal = items.reduce((sum, item) => sum.plus(item.lineTotal), new D(0));
    const deliveryCharge = deliveryFeeFor({
      orderType: args.orderType,
      subtotal,
      deliveryCharge: settings.deliveryCharge,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
    });
    const totals = calculateTotals({
      subtotal,
      taxRatePercent: settings.taxRatePercent,
      deliveryCharge,
    });
    const preparingAt = new Date(args.placedAt.getTime() + 3 * 60_000);
    const readyAt = new Date(args.placedAt.getTime() + 12 * 60_000);
    const servedAt = new Date(args.placedAt.getTime() + 20 * 60_000);
    const paidAt = new Date(args.placedAt.getTime() + 26 * 60_000);
    const table = args.tableName ? tables[args.tableName] : undefined;

    const order = await db.order.create({
      data: {
        restaurantId: restaurant.id,
        orderNumber,
        orderType: args.orderType,
        status: "PAID",
        paymentStatus: "PAID",
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxRatePercent: settings.taxRatePercent,
        taxAmount: totals.taxAmount,
        deliveryCharge: totals.deliveryCharge,
        total: totals.total,
        customerName: args.customerName,
        customerPhone: "9876543210",
        deliveryAddress:
          args.orderType === OrderType.DELIVERY
            ? "B-402, Sunrise Residency, Navrangpura, Ahmedabad"
            : null,
        tableId: table?.id ?? null,
        verificationMethod: args.orderType === OrderType.DINE_IN ? "PIN" : "BYPASS",
        placedAt: args.placedAt,
        preparingAt,
        readyAt,
        servedAt: args.orderType === OrderType.DINE_IN ? servedAt : null,
        paidAt,
        paymentMethod: "upi",
        createdAt: args.placedAt,
        items: { create: items },
        statusHistory: {
          create: [
            {
              fromStatus: null,
              toStatus: "PLACED",
              actorType: "CUSTOMER",
              createdAt: args.placedAt,
            },
            {
              fromStatus: "PLACED",
              toStatus: "PREPARING",
              actorType: "STAFF",
              createdAt: preparingAt,
            },
            {
              fromStatus: "PREPARING",
              toStatus: "READY",
              actorType: "STAFF",
              createdAt: readyAt,
            },
            {
              fromStatus: "READY",
              toStatus: "PAID",
              actorType: "CUSTOMER",
              createdAt: paidAt,
            },
          ],
        },
        payments: {
          create: {
            provider: PaymentProvider.DEMO,
            providerPaymentId: `seed-pay-${orderNumber}`,
            amount: totals.total,
            status: "PAID",
            method: "upi",
            createdAt: paidAt,
          },
        },
      },
    });
    placedPaidOrders.push({
      id: order.id,
      orderNumber,
      tableId: table?.id ?? null,
    });
  }

  // Six prior days of paid orders give the owner dashboard a realistic trend.
  for (let daysAgo = 6; daysAgo >= 1; daysAgo--) {
    const day = startOfDayISTDaysAgo(daysAgo);
    const count = daysAgo === 6 ? 3 : daysAgo === 5 ? 4 : daysAgo === 4 ? 3 : daysAgo === 3 ? 5 : daysAgo === 2 ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const orderType = orderTypes[(i + daysAgo) % orderTypes.length]!;
      const tableName =
        orderType === OrderType.DINE_IN
          ? `Table ${1 + ((i * 3 + daysAgo) % 8)}`
          : undefined;
      await addPaidOrder({
        placedAt: atTimeIST(day, 12 + i * 2, (i * 13 + daysAgo * 7) % 55),
        comboIndex: i + daysAgo * 2,
        orderType,
        tableName,
        customerName: customerNames[(i + daysAgo) % customerNames.length]!,
      });
    }
  }

  // Today's completed sales (placed a little before now so they're within today's IST range).
  const now = new Date();
  for (let i = 0; i < 4; i++) {
    const placedAt = new Date(now.getTime() - (80 - i * 18) * 60_000);
    const orderType = orderTypes[i % orderTypes.length]!;
    await addPaidOrder({
      placedAt,
      comboIndex: i + 3,
      orderType,
      tableName: orderType === OrderType.DINE_IN ? `Table ${i + 1}` : undefined,
      customerName: customerNames[i]!,
    });
  }

  // Live tickets for the kitchen display and manager queue.
  async function addLiveOrder(args: {
    status: "PLACED" | "PREPARING" | "READY";
    placedAt: Date;
    comboIndex: number;
    orderType: OrderType;
    tableName?: string;
    customerName: string;
    customerPhone: string;
    notes?: string;
  }) {
    const orderNumber = nextNumber++;
    const combo = combos[args.comboIndex % combos.length]!;
    const items = combo.map(([name, quantity]) => {
      const item = itemsByName[name]!;
      return {
        menuItemId: item.id,
        name: item.name,
        price: item.price,
        quantity,
        lineTotal: round2(item.price.mul(quantity)),
      };
    });
    const subtotal = items.reduce((sum, item) => sum.plus(item.lineTotal), new D(0));
    const deliveryCharge = deliveryFeeFor({
      orderType: args.orderType,
      subtotal,
      deliveryCharge: settings.deliveryCharge,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
    });
    const totals = calculateTotals({
      subtotal,
      taxRatePercent: settings.taxRatePercent,
      deliveryCharge,
    });
    const table = args.tableName ? tables[args.tableName] : undefined;
    const preparingAt =
      args.status === "PREPARING" || args.status === "READY"
        ? new Date(args.placedAt.getTime() + 2 * 60_000)
        : null;
    const readyAt =
      args.status === "READY" ? new Date(args.placedAt.getTime() + 11 * 60_000) : null;
    await db.order.create({
      data: {
        restaurantId: restaurant.id,
        orderNumber,
        orderType: args.orderType,
        status: args.status,
        paymentStatus: "PENDING",
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxRatePercent: settings.taxRatePercent,
        taxAmount: totals.taxAmount,
        deliveryCharge: totals.deliveryCharge,
        total: totals.total,
        customerName: args.customerName,
        customerPhone: args.customerPhone,
        tableId: table?.id ?? null,
        verificationMethod: args.orderType === OrderType.DINE_IN ? "PIN" : "BYPASS",
        notes: args.notes,
        placedAt: args.placedAt,
        preparingAt,
        readyAt,
        createdAt: args.placedAt,
        items: { create: items },
        statusHistory: {
          create: [
            {
              fromStatus: null,
              toStatus: "PLACED",
              actorType: "CUSTOMER",
              createdAt: args.placedAt,
            },
            ...(preparingAt
              ? [
                  {
                    fromStatus: "PLACED" as const,
                    toStatus: "PREPARING" as const,
                    actorType: "STAFF",
                    createdAt: preparingAt,
                  },
                ]
              : []),
            ...(readyAt
              ? [
                  {
                    fromStatus: "PREPARING" as const,
                    toStatus: "READY" as const,
                    actorType: "STAFF",
                    createdAt: readyAt,
                  },
                ]
              : []),
          ],
        },
      },
    });
    return orderNumber;
  }

  await addLiveOrder({
    status: "READY",
    placedAt: new Date(now.getTime() - 16 * 60_000),
    comboIndex: 2,
    orderType: OrderType.DINE_IN,
    tableName: "Table 3",
    customerName: "Riya Kapoor",
    customerPhone: "9825012345",
    notes: "Less chilli on the naan, please.",
  });
  await addLiveOrder({
    status: "PREPARING",
    placedAt: new Date(now.getTime() - 6 * 60_000),
    comboIndex: 7,
    orderType: OrderType.TAKEAWAY,
    customerName: "Dev Patel",
    customerPhone: "9898123456",
  });
  const placedNumber = await addLiveOrder({
    status: "PLACED",
    placedAt: new Date(now.getTime() - 2 * 60_000),
    comboIndex: 4,
    orderType: OrderType.DINE_IN,
    tableName: "Table 5",
    customerName: "Isha Shah",
    customerPhone: "9727012345",
  });

  // A freshly placed order is OCCUPIED; the others remain available after clearing.
  await db.diningTable.updateMany({
    where: { id: { in: [tables["Table 3"]!.id, tables["Table 5"]!.id] } },
    data: { status: "OCCUPIED" },
  });

  await db.serviceRequest.create({
    data: {
      restaurantId: restaurant.id,
      tableId: tables["Table 6"]!.id,
      type: ServiceRequestType.WAITER,
      note: "Needs extra napkins",
      createdAt: new Date(now.getTime() - 4 * 60_000),
    },
  });

  // One private recovery review and one public review for the owner's review screen.
  const reviewOrder = placedPaidOrders[placedPaidOrders.length - 2];
  if (reviewOrder) {
    const order = await db.order.findUnique({ where: { id: reviewOrder.id } });
    if (order) {
      await db.review.create({
        data: {
          restaurantId: restaurant.id,
          orderId: order.id,
          tableId: order.tableId,
          rating: 2,
          comment: "The Manchurian arrived lukewarm and we had to ask twice for water.",
          customerName: order.customerName,
          isPrivate: true,
          createdAt: new Date(now.getTime() - 25 * 60_000),
        },
      });
      const publicOrder = placedPaidOrders[placedPaidOrders.length - 3];
      if (publicOrder) {
        await db.review.create({
          data: {
            restaurantId: restaurant.id,
            orderId: publicOrder.id,
            tableId: publicOrder.tableId,
            rating: 5,
            comment: "Beautifully spiced and piping hot. The garlic naan is a must.",
            customerName: "Ananya Rao",
            isPrivate: false,
            createdAt: new Date(now.getTime() - 40 * 60_000),
          },
        });
      }
    }
  }

  await db.restaurant.update({
    where: { id: restaurant.id },
    data: { orderSequence: nextNumber - 1 },
  });

  console.log("Seed complete:", {
    restaurant: restaurant.name,
    slug: restaurant.slug,
    tables: tableNames.length,
    menuItems: Object.keys(itemsByName).length,
    orders: nextNumber - 1001,
    lastOrderNumber: nextNumber - 1,
    superAdmin: {
      email: superAdmin.email,
      password: superAdminPassword,
      panel: "/super-admin",
    },
    demoLogins: [
      "owner@spiceroute.test / Owner@123",
      "manager@spiceroute.test / Manager@123",
      "cashier@spiceroute.test / Cashier@123",
      "kitchen@spiceroute.test / Kitchen@123",
    ],
    ownerPin,
    contract: {
      start: restaurant.contractStartDate?.toISOString(),
      expiry: restaurant.contractExpiryDate?.toISOString(),
      status: restaurant.status,
    },
    sampleTablePin: decryptPin(
      (await db.diningTable.findUniqueOrThrow({ where: { id: tables["Table 1"]!.id } })).pinEncrypted,
    ),
  });
  void placedNumber;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
