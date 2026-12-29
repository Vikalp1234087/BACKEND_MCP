import { Pool } from "pg";
import dotenv from "dotenv";

dotenv.config();

export const pgPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

pgPool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err);
});



export async function testPostgresConnection() {
    try {
        // 1. Verify database connection and identity
        const identity = await pgPool.query(`
            SELECT current_user, current_database();
        `);

        console.error("Connected:", identity.rows[0]);

        // 2. Verify SELECT permission
        const result = await pgPool.query(
            "SELECT id, name, email FROM users LIMIT 1"
        );

        console.error("SELECT permission works:", result.rows);

    } catch (error) {
        console.error("PostgreSQL test failed:", error);
        throw error;
    }
}
