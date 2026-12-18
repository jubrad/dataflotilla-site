export const menu = [
  {drink:'Espresso',price:3,initial:4},
  {drink:'Latte',price:5,initial:6},
  {drink:'Matcha',price:6,initial:3},
];
export function update(i,qty) {
  if (!Number.isSafeInteger(qty) || qty < 0 || qty > 999) throw Error('Invalid quantity');
  return "UPDATE orders SET units = "+qty+" WHERE drink = '"+menu[i].drink+"';";
}
