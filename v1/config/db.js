import mysql from "mysql2/promise";

import {
    NODE_ENV,

    // Railway
    Railway_DB_HOST,
    Railway_DB_PORT,
    Railway_DB_USER,
    Railway_DB_PASSWORD,
    Railway_DB_NAME,

    // Local
    DB_HOST,
    DB_PORT,
    DB_USER,
    DB_PASSWORD,
    DB_NAME,
} from "./index.js";

// Kiểm tra môi trường
const isProduction = NODE_ENV === "production";

// Lựa chọn database
const dbConfig = isProduction
    ? {
          host: Railway_DB_HOST,
          port: Number(Railway_DB_PORT),
          user: Railway_DB_USER,
          password: Railway_DB_PASSWORD,
          database: Railway_DB_NAME,
      }
    : {
          host: DB_HOST,
          port: Number(DB_PORT),
          user: DB_USER,
          password: DB_PASSWORD,
          database: DB_NAME,
      };

const pool = mysql.createPool({
    ...dbConfig,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
});

// Kiểm tra kết nối
const testDBConnection = async () => {
    try {
        const connection = await pool.getConnection();

        console.log(`✅ Kết nối MySQL thành công (${isProduction ? "Railway" : "Local"})!`);

        connection.release();
    } catch (error) {
        console.error("❌ Lỗi kết nối MySQL:", error.message);
    }
};

testDBConnection();

export default pool;
