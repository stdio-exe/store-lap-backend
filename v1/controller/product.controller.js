import pool from "../config/db.js";
import { deleteMultipleImages, uploadMultipleImages } from "../services/cloudinary.service.js";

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

const toNullableNumber = (val) => {
    if (val === undefined || val === null || val === "") return null;
    const num = Number(val);
    return Number.isNaN(num) ? null : num;
};

// 1. Thêm sản phẩm mới
const createProduct = async (req, res) => {
    const connection = await pool.getConnection();
    let uploadedImages = [];

    try {
        const {
            sku,
            name,
            cpu,
            card,
            ram,
            storage,
            screen,
            battery,
            weight,
            os,
            price,
            stock,
            original_price,
            category,
            warranty,
        } = req.body;

        // Kiểm tra 2 trường NOT NULL trong bảng products
        if (!sku?.trim() || !name?.trim()) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Vui lòng nhập đầy đủ SKU và tên sản phẩm.",
            });
        }

        const normalizedSku = sku.trim();

        // Kiểm tra trùng SKU
        const [existing] = await connection.query("SELECT id FROM products WHERE sku = ? LIMIT 1", [
            normalizedSku,
        ]);

        if (existing.length > 0) {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Mã SKU đã tồn tại.",
            });
        }

        // Upload ảnh lên Cloudinary nếu có chọn file
        const files = req.files || [];
        if (files.length > 0) {
            uploadedImages = await uploadMultipleImages(files);
        }

        await connection.beginTransaction();

        // Thêm sản phẩm vào bảng products
        const [result] = await connection.query(
            `INSERT INTO products (
        sku, name, cpu, card, ram, storage, screen, battery, weight, os,
        price, stock, original_price, category, warranty
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                normalizedSku,
                name.trim(),
                cpu?.trim() || null,
                card?.trim() || null,
                ram?.trim() || null,
                storage?.trim() || null,
                screen?.trim() || null,
                battery?.trim() || null,
                weight?.trim() || null,
                os?.trim() || null,
                toNullableNumber(price),
                toNullableNumber(stock),
                toNullableNumber(original_price),
                category?.trim() || null,
                toNullableNumber(warranty),
            ],
        );

        const productId = result.insertId;

        // Bulk insert ảnh vào bảng product_images
        if (uploadedImages.length > 0) {
            const imageValues = uploadedImages.map((img) => [productId, img.url, img.public_id]);

            await connection.query(
                "INSERT INTO product_images (product_id, url, public_id) VALUES ?",
                [imageValues],
            );
        }

        await connection.commit();

        // Lấy lại sản phẩm kèm danh sách ảnh
        const [productRows] = await pool.query("SELECT * FROM products WHERE id = ? LIMIT 1", [
            productId,
        ]);
        const [imageRows] = await pool.query(
            "SELECT id, product_id, url, public_id FROM product_images WHERE product_id = ?",
            [productId],
        );

        return res.status(201).json({
            status: "success",
            data: {
                ...productRows[0],
                images: imageRows,
            },
            message: "Thêm sản phẩm thành công.",
        });
    } catch (err) {
        await connection.rollback();

        // Nếu lưu DB lỗi sau khi đã upload ảnh thì xóa ảnh rác trên Cloudinary
        if (uploadedImages.length > 0) {
            await deleteMultipleImages(uploadedImages.map((img) => img.public_id));
        }

        if (err.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Mã SKU đã tồn tại.",
            });
        }

        console.error("createProduct error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    } finally {
        connection.release();
    }
};

// 2. Sửa sản phẩm
const updateProduct = async (req, res) => {
    const connection = await pool.getConnection();
    let newUploadedImages = [];

    try {
        const productId = req.body.id;
        const {
            sku,
            name,
            cpu,
            card,
            ram,
            storage,
            screen,
            battery,
            weight,
            os,
            price,
            stock,
            original_price,
            category,
            warranty,
        } = req.body;

        if (!productId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id sản phẩm cần cập nhật.",
            });
        }

        // Kiểm tra sản phẩm tồn tại
        const [existingRows] = await connection.query(
            "SELECT id FROM products WHERE id = ? LIMIT 1",
            [productId],
        );

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy sản phẩm.",
            });
        }

        if (!sku?.trim() || !name?.trim()) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Vui lòng nhập đầy đủ SKU và tên sản phẩm.",
            });
        }

        const normalizedSku = sku.trim();

        // Kiểm tra trùng SKU với sản phẩm khác
        const [duplicateSku] = await connection.query(
            "SELECT id FROM products WHERE sku = ? AND id != ? LIMIT 1",
            [normalizedSku, productId],
        );

        if (duplicateSku.length > 0) {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Mã SKU đã được sử dụng bởi sản phẩm khác.",
            });
        }

        const files = req.files || [];
        let oldPublicIds = [];

        // Nếu người dùng có upload ảnh mới thì lấy danh sách ảnh cũ & upload ảnh mới trước
        if (files.length > 0) {
            const [oldImages] = await connection.query(
                "SELECT public_id FROM product_images WHERE product_id = ?",
                [productId],
            );
            oldPublicIds = oldImages.map((img) => img.public_id).filter(Boolean);
            newUploadedImages = await uploadMultipleImages(files);
        }

        await connection.beginTransaction();

        await connection.query(
            `UPDATE products
       SET sku = ?, name = ?, cpu = ?, card = ?, ram = ?, storage = ?,
           screen = ?, battery = ?, weight = ?, os = ?, price = ?, stock = ?,
           original_price = ?, category = ?, warranty = ?
       WHERE id = ?`,
            [
                normalizedSku,
                name.trim(),
                cpu?.trim() || null,
                card?.trim() || null,
                ram?.trim() || null,
                storage?.trim() || null,
                screen?.trim() || null,
                battery?.trim() || null,
                weight?.trim() || null,
                os?.trim() || null,
                toNullableNumber(price),
                toNullableNumber(stock),
                toNullableNumber(original_price),
                category?.trim() || null,
                toNullableNumber(warranty),
                productId,
            ],
        );

        // Chỉ thay thế bảng product_images nếu có upload ảnh mới
        if (newUploadedImages.length > 0) {
            await connection.query("DELETE FROM product_images WHERE product_id = ?", [productId]);

            const imageValues = newUploadedImages.map((img) => [productId, img.url, img.public_id]);

            await connection.query(
                "INSERT INTO product_images (product_id, url, public_id) VALUES ?",
                [imageValues],
            );
        }

        await connection.commit();

        // Commit thành công rồi mới xóa ảnh cũ trên Cloudinary
        if (oldPublicIds.length > 0) {
            await deleteMultipleImages(oldPublicIds);
        }

        const [updatedRows] = await pool.query("SELECT * FROM products WHERE id = ? LIMIT 1", [
            productId,
        ]);
        const [imageRows] = await pool.query(
            "SELECT id, product_id, url, public_id FROM product_images WHERE product_id = ?",
            [productId],
        );

        return res.status(200).json({
            status: "success",
            data: {
                ...updatedRows[0],
                images: imageRows,
            },
            message: "Cập nhật sản phẩm thành công.",
        });
    } catch (err) {
        await connection.rollback();

        if (newUploadedImages.length > 0) {
            await deleteMultipleImages(newUploadedImages.map((img) => img.public_id));
        }

        if (err.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Mã SKU đã được sử dụng bởi sản phẩm khác.",
            });
        }

        console.error("updateProduct error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    } finally {
        connection.release();
    }
};

// 3. Xóa sản phẩm
const deleteProduct = async (req, res) => {
    const connection = await pool.getConnection();

    try {
        const productId = req.body.id;

        if (!productId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id sản phẩm cần xóa.",
            });
        }

        const [existingRows] = await connection.query(
            "SELECT id FROM products WHERE id = ? LIMIT 1",
            [productId],
        );

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy sản phẩm.",
            });
        }

        const [imageRows] = await connection.query(
            "SELECT public_id FROM product_images WHERE product_id = ?",
            [productId],
        );
        const publicIds = imageRows.map((img) => img.public_id).filter(Boolean);

        await connection.beginTransaction();

        await connection.query("DELETE FROM product_images WHERE product_id = ?", [productId]);
        await connection.query("DELETE FROM products WHERE id = ?", [productId]);

        await connection.commit();

        // Xóa DB xong mới xóa ảnh trên Cloudinary
        if (publicIds.length > 0) {
            await deleteMultipleImages(publicIds);
        }

        return res.status(200).json({
            status: "success",
            message: "Xóa sản phẩm thành công.",
        });
    } catch (err) {
        await connection.rollback();

        // Sản phẩm đã có trong order_items (ràng buộc khóa ngoại)
        if (err.code === "ER_ROW_IS_REFERENCED_2") {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Không thể xóa sản phẩm vì đã có trong đơn hàng.",
            });
        }

        console.error("deleteProduct error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    } finally {
        connection.release();
    }
};

export { getProducts, getProductById, createProduct, updateProduct, deleteProduct };
