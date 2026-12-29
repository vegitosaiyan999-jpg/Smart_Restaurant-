import { db } from "./db";
import { MENU_ITEM_SELECT } from "./menu-select";
import { serializeCategory, serializeMenuItem } from "./serializers";
import type { CategoryDTO, MenuItemDTO } from "./types";

export async function getOwnerMenu(restaurantId: string): Promise<CategoryDTO[]> {
  const categories = await db.category.findMany({
    where: { restaurantId },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      sortOrder: true,
      isActive: true,
      menuItems: {
        orderBy: { sortOrder: "asc" },
        select: MENU_ITEM_SELECT,
      },
    },
  });
  return categories.map(serializeCategory);
}

export async function getMenuItemDTO(
  id: string,
  restaurantId: string,
): Promise<MenuItemDTO | null> {
  const item = await db.menuItem.findFirst({
    where: { id, restaurantId },
    select: MENU_ITEM_SELECT,
  });
  return item ? serializeMenuItem(item) : null;
}
