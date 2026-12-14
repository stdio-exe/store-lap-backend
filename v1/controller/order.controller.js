import pool from "../config/db.js";

const createOrder = async (req, res) => {
    const {
        user_id,
        cart_items,
        name,
        phone,
        email,
        city,
        ward,
        address,
        notes,
        payment_method = "Online",
        voucher_code,
    } = req.body;

    if (!Array.isArray(cart_items) || cart_items.length === 0) {
        return res.status(400).json({
            status: "error",
            code: 400,
            message: "Giỏ hàng không được để trống.",
        });
    }

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const sortedCartItems = [...cart_items].sort(
            (a, b) => Number(a.product_id) - Number(b.product_id),
        );

        const products = [];
        for (const item of sortedCartItems) {
            const quantity = Number(item.quantity);
            if (!Number.isInteger(quantity) || quantity <= 0) {
                throw new Error(`Số lượng sản phẩm (id: ${item.product_id}) không hợp lệ.`);
            }

            // Dùng FOR UPDATE để khóa dòng sản phẩm, tránh 2 người đặt vượt quá tồn kho cùng lúc
            const [rows] = await connection.query(
                "SELECT * FROM products WHERE id = ? LIMIT 1 FOR UPDATE",
                [item.product_id],
            );

            if (rows.length === 0) {
                throw new Error(`Không tìm thấy sản phẩm có id ${item.product_id}`);
            }

            const product = rows[0];
            const currentStock = Number(product.stock);

            if (currentStock < quantity) {
                throw new Error(
                    `Sản phẩm "${product.name}" chỉ còn ${currentStock} sản phẩm trong kho.`,
                );
            }

            products.push({
                ...item,
                quantity,
                product,
            });
        }

        const subTotal = products.reduce((sum, item) => {
            return sum + Number(item.product.price) * item.quantity;
        }, 0);

        let discountAmount = 0;
        let appliedVoucherId = null;

        if (voucher_code && String(voucher_code).trim()) {
            const cleanCode = String(voucher_code).trim().toUpperCase();
            const [voucherRows] = await connection.query(
                "SELECT * FROM vouchers WHERE UPPER(code) = ? LIMIT 1 FOR UPDATE",
                [cleanCode],
            );

            if (voucherRows.length === 0) {
                throw new Error("Mã giảm giá không tồn tại.");
            }

            const voucher = voucherRows[0];
            const now = new Date();

            if (Number(voucher.is_active) !== 1) {
                throw new Error("Mã giảm giá hiện đang tạm khóa.");
            }

            if (now < new Date(voucher.start_date)) {
                throw new Error("Mã giảm giá chưa đến thời gian sử dụng.");
            }

            if (now > new Date(voucher.end_date)) {
                throw new Error("Mã giảm giá đã hết hạn.");
            }

            if (Number(voucher.used_count) >= Number(voucher.usage_limit)) {
                throw new Error("Mã giảm giá đã hết lượt sử dụng.");
            }

            const minOrderValue = Number(voucher.min_order_value);
            if (subTotal < minOrderValue) {
                throw new Error(
                    `Đơn hàng cần đạt tối thiểu ${minOrderValue.toLocaleString("vi-VN")}đ để áp dụng mã này.`,
                );
            }

            const discountValue = Number(voucher.discount_value);

            if (voucher.discount_type === "fixed") {
                discountAmount = discountValue;
            } else if (voucher.discount_type === "percent") {
                discountAmount = Math.floor((subTotal * discountValue) / 100);

                if (
                    voucher.max_discount !== null &&
                    discountAmount > Number(voucher.max_discount)
                ) {
                    discountAmount = Number(voucher.max_discount);
                }
            }

            if (discountAmount > subTotal) {
                discountAmount = subTotal;
            }

            appliedVoucherId = voucher.id;
        }

        const totalPayment = subTotal - discountAmount;

        let existingOrders = [];
        let randomOrderId = null;
        do {
            randomOrderId = Math.floor(1000000000 + Math.random() * 9000000000);
            const [rows] = await connection.query(
                "SELECT id FROM orders WHERE order_id = ? LIMIT 1",
                [randomOrderId],
            );
            existingOrders = rows;
        } while (existingOrders.length > 0);

        const [orderResult] = await connection.query(
            `INSERT INTO orders (
        order_id, user_id, payment_status, status, payment_method,
        total_payment, receiver_name, receiver_phone, receiver_email,
        address, city, ward, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                randomOrderId,
                user_id,
                "Unpaid",
                "waiting_payment",
                payment_method,
                totalPayment,
                name,
                phone,
                email,
                address,
                city,
                ward,
                notes,
            ],
        );

        const insertedOrderId = orderResult.insertId;

        const orderItemValues = products.map((item) => [
            insertedOrderId,
            item.product_id,
            item.quantity,
            Number(item.product.price),
        ]);

        await connection.query(
            "INSERT INTO order_items (order_id, product_id, quantity, price) VALUES ?",
            [orderItemValues],
        );

        // Trừ số lượng tồn kho tương ứng cho từng sản phẩm
        for (const item of products) {
            await connection.query("UPDATE products SET stock = stock - ? WHERE id = ?", [
                item.quantity,
                item.product_id,
            ]);
        }

        if (appliedVoucherId) {
            await connection.query("UPDATE vouchers SET used_count = used_count + 1 WHERE id = ?", [
                appliedVoucherId,
            ]);
        }

        await connection.commit();

        const [savedOrderRows] = await connection.query(
            "SELECT * FROM orders WHERE id = ? LIMIT 1",
            [insertedOrderId],
        );

        const savedOrder = {
            ...savedOrderRows[0],
            items: products,
        };

        res.status(200).json({
            status: "success",
            data: [savedOrder],
            message: "Tạo order thành công.",
        });
    } catch (err) {
        await connection.rollback();
        res.status(500).json({
            status: "error",
            code: 500,
            message: err.message,
        });
    } finally {
        connection.release();
    }
};

const VALID_PHASES = [
    "waiting_payment",
    "pending_confirmation",
    "awaiting_pickup",
    "inTransit",
    "delivered",
    "cancelled",
];

const getHistoryOrder = async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({
                status: "error",
                message: "Unauthorized",
            });
        }

        const { phase } = req.params;

        if (!VALID_PHASES.includes(phase)) {
            return res.status(400).json({
                status: "error",
                message: `Trạng thái đơn hàng không hợp lệ: ${phase}`,
            });
        }

        const [orders] = await pool.query(
            `SELECT * FROM orders 
             WHERE user_id = ? 
               AND status = ? 
             ORDER BY created_at DESC, id DESC`,
            [userId, phase],
        );

        if (orders.length === 0) {
            return res.status(200).json({
                status: "success",
                data: [],
            });
        }

        const orderIDs = orders.map((order) => order.id);

        const [itemRows] = await pool.query(
            `SELECT 
            oi.id AS item_id,
            oi.order_id,
            oi.product_id,
            oi.quantity,
            oi.price AS order_price,
            p.*
        FROM order_items oi
        LEFT JOIN products p ON oi.product_id = p.id
        WHERE oi.order_id IN (?)`,
            [orderIDs],
        );

        const productIds = [...new Set(itemRows.map((row) => row.product_id).filter(Boolean))];

        const imagesByProductId = {};
        if (productIds.length > 0) {
            const [imageRows] = await pool.query(
                "SELECT * FROM product_images WHERE product_id IN (?)",
                [productIds],
            );

            for (const img of imageRows) {
                if (!imagesByProductId[img.product_id]) {
                    imagesByProductId[img.product_id] = [];
                }
                imagesByProductId[img.product_id].push(img);
            }
        }

        const itemsByOrderId = {};
        for (const row of itemRows) {
            const { item_id, order_id, product_id, quantity, order_price, ...productData } = row;

            const productImages = imagesByProductId[product_id] || [];

            if (!itemsByOrderId[order_id]) {
                itemsByOrderId[order_id] = [];
            }

            itemsByOrderId[order_id].push({
                id: item_id,
                product_id,
                quantity,
                price: order_price,
                product: {
                    ...productData,
                    images: productImages,
                },
            });
        }

        const ordersWithItems = orders.map((order) => ({
            ...order,
            items: itemsByOrderId[order.id] || [],
        }));

        return res.status(200).json({
            status: "success",
            data: ordersWithItems,
        });
    } catch (err) {
        console.error("getHistoryOrder error:", err);
        return res.status(500).json({
            status: "error",
            message: err.message,
        });
    }
};

const getUserOrderDetail = async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({
                status: "error",
                message: "Unauthorized",
            });
        }

        const orderId = req.params.orderId;
        if (!orderId) {
            return res.status(400).json({
                status: "error",
                message: "Thiếu mã đơn hàng (orderId).",
            });
        }

        const [orderRows] = await pool.query(
            `SELECT * FROM orders 
             WHERE order_id = ? AND user_id = ? 
            LIMIT 1`,
            [orderId, userId],
        );

        const order = orderRows[0];
        if (!order) {
            return res.status(404).json({
                status: "error",
                message: "Không tìm thấy đơn hàng.",
            });
        }

        const [itemRows] = await pool.query(
            `SELECT 
        oi.id AS item_id,
        oi.order_id,
        oi.product_id,
        oi.quantity,
        oi.price AS order_price,
        p.*
      FROM order_items oi
      LEFT JOIN products p ON oi.product_id = p.id
      WHERE oi.order_id = ?`,
            [order.id],
        );

        const productIds = [...new Set(itemRows.map((row) => row.product_id).filter(Boolean))];

        const imagesByProductId = {};
        if (productIds.length > 0) {
            const [imageRows] = await pool.query(
                "SELECT * FROM product_images WHERE product_id IN (?)",
                [productIds],
            );

            for (const img of imageRows) {
                if (!imagesByProductId[img.product_id]) {
                    imagesByProductId[img.product_id] = [];
                }
                imagesByProductId[img.product_id].push(img);
            }
        }

        const items = itemRows.map((row) => {
            const { item_id, order_id, product_id, quantity, order_price, ...productData } = row;

            const productImages = imagesByProductId[product_id] || [];

            return {
                id: item_id,
                product_id,
                quantity,
                price: order_price,
                subtotal: Number(order_price) * Number(quantity),
                product: {
                    ...productData,
                    images: productImages,
                },
            };
        });

        return res.status(200).json({
            status: "success",
            data: {
                ...order,
                items,
            },
        });
    } catch (err) {
        console.error("getUserOrderDetail error:", err);
        return res.status(500).json({
            status: "error",
            message: err.message,
        });
    }
};
export { createOrder, getHistoryOrder, getUserOrderDetail };
