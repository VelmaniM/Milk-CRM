import { getDb, resetCachedDb } from "@/lib/db/sqlite";

const db = getDb();
const counts = {
  routes: (db.prepare("SELECT COUNT(*) as c FROM delivery_routes").get() as { c: number }).c,
  products: (db.prepare("SELECT COUNT(*) as c FROM products").get() as { c: number }).c,
  categories: (db.prepare("SELECT COUNT(*) as c FROM stock_categories").get() as { c: number }).c,
  users: (db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number }).c,
};
console.log("MILKFLOW local SQLite DB ready:", counts);
resetCachedDb();

