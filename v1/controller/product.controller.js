import pool from "../config/db.js";

const getProducts = async (req, res) => {
    try {
        const { category } = req.params;
        const {
            q = "",
            orderBy = "default",
            order = "1",
            page = "1",
            limit = "10",
            priceRange = "[]",
            brand = "[]",
            cpu = "[]",
            ram = "[]",
            storage = "[]",
        } = req.query;

        const priceArr = JSON.parse(priceRange);
        const brandArr = JSON.parse(brand);
        const cpuArr = JSON.parse(cpu);
        const ramArr = JSON.parse(ram);
        const storageArr = JSON.parse(storage);

        const conditions = [];
        const params = [];

        if (category && category !== "all") {
            const categoryList = category
                .split(/[-,]/)
                .map((c) => c.trim())
                .filter(Boolean);

            for (const cat of categoryList) {
                conditions.push("FIND_IN_SET(?, LOWER(p.category)) > 0");
                params.push(cat.toLowerCase());
            }
        }

        if (q && q.trim() !== "") {
            const words = q.trim().split(/\s+/).filter(Boolean);

            for (const word of words) {
                const keyword = `%${word.toLowerCase()}%`;
                conditions.push(`(
                            LOWER(p.name) LIKE ? 
                            OR LOWER(p.cpu) LIKE ? 
                            OR LOWER(p.card) LIKE ? 
                            OR LOWER(p.ram) LIKE ? 
                            OR LOWER(p.storage) LIKE ? 
                            OR LOWER(p.category) LIKE ?
                )`);
                params.push(keyword, keyword, keyword, keyword, keyword, keyword);
            }
        }

        if (priceArr.length > 0) {
            const priceConds = [];
            for (const item of priceArr) {
                if (item === "0-15") {
                    priceConds.push("p.price < ?");
                    params.push(15_000_000);
                } else if (item === "15-20") {
                    priceConds.push("(p.price >= ? AND p.price <= ?)");
                    params.push(15_000_000, 20_000_000);
                } else if (item === "20-25") {
                    priceConds.push("(p.price >= ? AND p.price <= ?)");
                    params.push(20_000_000, 25_000_000);
                } else if (item === "25-30") {
                    priceConds.push("(p.price >= ? AND p.price <= ?)");
                    params.push(25_000_000, 30_000_000);
                } else if (item === "30-35") {
                    priceConds.push("(p.price >= ? AND p.price <= ?)");
                    params.push(30_000_000, 35_000_000);
                } else if (item === "35") {
                    priceConds.push("p.price > ?");
                    params.push(35_000_000);
                }
            }
            if (priceConds.length > 0) {
                conditions.push(`(${priceConds.join(" OR ")})`);
            }
        }

        if (brandArr.length > 0) {
            const brandConds = [];
            for (const b of brandArr) {
                const cleanBrand = b.trim().toLowerCase();
                if (cleanBrand) {
                    brandConds.push("LOWER(p.name) LIKE ?");
                    params.push(`%${cleanBrand}%`);
                }
            }
            if (brandConds.length > 0) {
                conditions.push(`(${brandConds.join(" OR ")})`);
            }
        }

        const cpuMap = {
            "Intel Core i5/Core 5": ["%Core i5%", "%Core 5%", "%Core Ultra 5%"],
            "Intel Core i7/Core 7": ["%Core i7%", "%Core 7%", "%Core Ultra 7%"],
            "AMD Ryzen 5": ["%Ryzen 5%", "%Ryzen AI 5%"],
            "AMD Ryzen 7": ["%Ryzen 7%", "%Ryzen AI 7%"],
            "Apple Silicon": [
                "%Apple M1%",
                "%Apple M2%",
                "%Apple M3%",
                "%Apple M4%",
                "%Apple Silicon%",
            ],
        };

        if (cpuArr.length > 0) {
            const cpuConds = [];
            for (const c of cpuArr) {
                const likes = cpuMap[c] || [`%${c}%`];
                for (const pattern of likes) {
                    cpuConds.push("REPLACE(REPLACE(p.cpu, '™', ''), '®', '') LIKE ?");
                    params.push(pattern);
                }
            }
            conditions.push(`(${cpuConds.join(" OR ")})`);
        }

        if (ramArr.length > 0) {
            const ramConds = [];
            for (const r of ramArr) {
                const clean = r.replace(/\s+/g, ""); // Biến "8 GB" hoặc "8GB" đều thành "8GB"
                ramConds.push("REPLACE(p.ram, ' ', '') LIKE ?");
                params.push(`%${clean}%`);
            }
            conditions.push(`(${ramConds.join(" OR ")})`);
        }

        if (storageArr.length > 0) {
            const storageConds = [];
            for (const s of storageArr) {
                const clean = s.replace(/\s+/g, ""); // Biến "512 GB" hoặc "512GB" đều thành "512GB"
                storageConds.push("REPLACE(p.storage, ' ', '') LIKE ?");
                params.push(`%${clean}%`);
            }
            conditions.push(`(${storageConds.join(" OR ")})`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

        const allowedSortMap = {
            price: "p.price",
            name: "p.name",
        };

        const normalizedOrderBy = String(orderBy || "default")
            .trim()
            .toLowerCase();
        const parsedOrder = parseInt(order, 10);
        const sortDir = parsedOrder === -1 ? "DESC" : "ASC";

        const sortCol =
            normalizedOrderBy === "default" ? "p.id" : allowedSortMap[normalizedOrderBy] || "p.id";

        const finalSortDir = normalizedOrderBy === "default" ? "ASC" : sortDir;

        const pageNum = parseInt(page, 10) || 1;
        const limitNum = parseInt(limit, 10) || 10;
        const offset = (pageNum - 1) * limitNum;

        const [productCount] = await pool.query(
            `SELECT COUNT(*) AS total FROM products p ${whereSql}`,
            params,
        );

        const [product] = await pool.query(
            `SELECT p.* FROM products p ${whereSql} ORDER BY ${sortCol} ${finalSortDir} LIMIT ? OFFSET ?`,
            [...params, limitNum, offset],
        );

        if (product.length > 0) {
            const ids = product.map((item) => item.id);
            const placeholders = ids.map(() => "?").join(", ");
            const [images] = await pool.query(
                `SELECT id, product_id, url, public_id FROM product_images WHERE product_id IN (${placeholders})`,
                ids,
            );

            const imgByProduct = {};
            for (const img of images) {
                if (!imgByProduct[img.product_id]) imgByProduct[img.product_id] = [];
                imgByProduct[img.product_id].push(img);
            }

            for (const item of product) {
                item.images = imgByProduct[item.id] || [];
            }
        }

        res.status(200).json({
            data: product,
            total: productCount[0].total,
            currentPage: page,
        });
    } catch (error) {
        res.status(500).json({
            message: "Error fetching laptop",
            error: error.message,
            stack: error.stack,
        });
    }
};

const getProductById = async (req, res) => {
    try {
        const { sku } = req.params;

        const [rows] = await pool.query("SELECT * FROM products WHERE sku = ? LIMIT 1", [sku]);

        if (rows.length === 0) {
            return res.status(404).json({
                data: null,
                status: "error",
                message: "Không tìm thấy sản phẩm",
            });
        }

        const product = rows[0];

        const [images] = await pool.query(
            "SELECT id, product_id, url, public_id FROM product_images WHERE product_id = ? ORDER BY id ASC",
            [product.id],
        );

        product.images = images;

        res.status(200).json({
            data: product,
            status: "success",
            message: "Lấy thông tin sản phẩm thành công",
        });
    } catch (error) {
        res.status(500).json({
            message: "Lỗi khi fetching sản phẩm",
            error: error.message,
            stack: error.stack,
        });
    }
};

export { getProducts, getProductById };
