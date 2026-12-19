import { Pool } from "pg";

const pool = new Pool({
  max: 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000, statement_timeout: 10000,
});
pool.on("error", () => console.error("Idle database connection failed"));

export default pool;
