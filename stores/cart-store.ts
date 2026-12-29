import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { MenuItemDTO } from "@/lib/types";

export type CartLine = {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  imageUrl: string | null;
};

type CartState = {
  lines: CartLine[];
  orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  tableId: string | null;
  verificationToken: string | null;
  verificationMethod: "LOCATION" | "PIN" | null;
  customerName: string;
  phone: string;
  address: string;
  notes: string;
  addItem: (item: MenuItemDTO, quantity?: number) => void;
  setQuantity: (menuItemId: string, quantity: number) => void;
  removeItem: (menuItemId: string) => void;
  clear: () => void;
  setOrderType: (type: CartState["orderType"]) => void;
  setTable: (tableId: string | null) => void;
  setVerification: (
    token: string | null,
    method: "LOCATION" | "PIN" | null,
  ) => void;
  setCustomer: (field: "customerName" | "phone" | "address" | "notes", value: string) => void;
};

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      orderType: "DINE_IN",
      tableId: null,
      verificationToken: null,
      verificationMethod: null,
      customerName: "",
      phone: "",
      address: "",
      notes: "",
      addItem: (item, quantity = 1) =>
        set((state) => {
          const existing = state.lines.find(
            (line) => line.menuItemId === item.id,
          );
          if (existing) {
            return {
              lines: state.lines.map((line) =>
                line.menuItemId === item.id
                  ? {
                      ...line,
                      quantity: Math.min(99, line.quantity + quantity),
                    }
                  : line,
              ),
            };
          }
          return {
            lines: [
              ...state.lines,
              {
                menuItemId: item.id,
                name: item.name,
                price: item.price,
                quantity,
                imageUrl: item.imageUrl,
              },
            ],
          };
        }),
      setQuantity: (menuItemId, quantity) =>
        set((state) => ({
          lines:
            quantity <= 0
              ? state.lines.filter((line) => line.menuItemId !== menuItemId)
              : state.lines.map((line) =>
                  line.menuItemId === menuItemId
                    ? { ...line, quantity: Math.min(99, quantity) }
                    : line,
                ),
        })),
      removeItem: (menuItemId) =>
        set((state) => ({
          lines: state.lines.filter((line) => line.menuItemId !== menuItemId),
        })),
      clear: () =>
        set({
          lines: [],
          tableId: null,
          verificationToken: null,
          verificationMethod: null,
          customerName: "",
          phone: "",
          address: "",
          notes: "",
        }),
      setOrderType: (orderType) => set({ orderType }),
      setTable: (tableId) => set({ tableId }),
      setVerification: (verificationToken, verificationMethod) =>
        set({ verificationToken, verificationMethod }),
      setCustomer: (field, value) => set({ [field]: value } as Partial<CartState>),
    }),
    {
      name: "sro-cart",
      partialize: (state) => ({
        lines: state.lines,
        orderType: state.orderType,
        tableId: state.tableId,
        verificationToken: state.verificationToken,
        verificationMethod: state.verificationMethod,
        customerName: state.customerName,
        phone: state.phone,
        address: state.address,
        notes: state.notes,
      }),
    },
  ),
);
