/** Public catalog rules; ALL money is recalculated on the API. */
export const TOPPINGS = [
  { id: "cheese", label: "Extra Cheese", price: 90 },
  { id: "chicken", label: "Extra Chicken", price: 140 },
  { id: "beef", label: "Extra Beef", price: 160 },
  { id: "pepperoni", label: "Pepperoni", price: 130 },
  { id: "mushrooms", label: "Mushrooms", price: 70 },
  { id: "olives", label: "Black Olives", price: 60 },
  { id: "jalapenos", label: "Jalapeños", price: 60 },
] as const;
export const PIZZA_SIZES = [
  { id: "small", label: 'Small (8")', multiplier: 0.8 },
  { id: "medium", label: 'Medium (10")', multiplier: 1 },
  { id: "large", label: 'Large (12")', multiplier: 1.35 },
] as const;
export const CRUST_OPTIONS = [
  { id: "thin", label: "Thin Crust", price: 0 },
  { id: "classic", label: "Classic Crust", price: 0 },
  { id: "thick", label: "Thick Crust", price: 40 },
  { id: "stuffed", label: "Cheese Stuffed Crust", price: 120 },
] as const;
export const DELIVERY_FEE = 60;
export const FREE_DELIVERY_THRESHOLD = 2000;
export const MAX_ITEMS_PER_ORDER = 50;
export const PIZZA_CATEGORIES = ["Classic Pizzas", "Vegetarian Pizzas", "Meat Lovers", "Specialty / Gourmet Pizzas"];
export type SizeId = typeof PIZZA_SIZES[number]["id"];
export type CrustId = typeof CRUST_OPTIONS[number]["id"];
export const toppingMap = new Map<string, (typeof TOPPINGS)[number]>(TOPPINGS.map((value) => [value.id, value]));
export const sizeMap = new Map<string, (typeof PIZZA_SIZES)[number]>(PIZZA_SIZES.map((value) => [value.id, value]));
export const crustMap = new Map<string, (typeof CRUST_OPTIONS)[number]>(CRUST_OPTIONS.map((value) => [value.id, value]));
export const roundBDT = (amount: number) => Math.round(amount);
export function pizzaUnitPrice(base: number, sizeId: string, crustId: string, extras: readonly string[], halfPrice?: number): number {
  const size = sizeMap.get(sizeId);
  const crust = crustMap.get(crustId);
  if (!size || !crust || extras.some((id) => !toppingMap.has(id))) throw new Error("Invalid pizza customization.");
  const pizzaPrice = halfPrice === undefined ? base : (base + halfPrice) / 2;
  return roundBDT(pizzaPrice * size.multiplier) + crust.price + extras.reduce((sum, id) => sum + (toppingMap.get(id)?.price ?? 0), 0);
}
