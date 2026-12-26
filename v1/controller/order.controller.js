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

const VALID_ORDER_STATUSES = [
    "all",
    "waiting_payment",
    "pending_confirmation",
    "awaiting_pickup",
    "inTransit",
    "delivered",
    "cancelled",
];

const VALID_PAYMENT_STATUSES = ["Pending", "Paid", "Unpaid"];
const VALID_PAYMENT_METHODS = ["Online", "Offline"];

// 1. Lấy tất cả đơn hàng theo status (từ req.params.status)
const getAllOrdersByStatus = async (req, res) => {
    try {
        const { status } = req.params;

        if (!status || !VALID_ORDER_STATUSES.includes(status)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: `Trạng thái đơn hàng không hợp lệ: ${status}`,
            });
        }

        const isAll = status === "all";
        const query = `
      SELECT 
        o.id,
        o.order_id,
        o.user_id,
        o.payment_status,
        o.status,
        o.payment_method,
        o.total_payment,
        o.receiver_name,
        o.receiver_phone,
        o.receiver_email,
        o.address,
        o.city,
        o.ward,
        o.notes,
        o.created_at,
        o.updated_at,
        COUNT(oi.id) AS item_count
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      ${isAll ? "" : "WHERE o.status = ?"}
      GROUP BY o.id
      ORDER BY o.created_at DESC, o.id DESC
    `;

        const params = isAll ? [] : [status];
        const [orders] = await pool.query(query, params);

        if (orders.length === 0) {
            return res.status(200).json({
                status: "success",
                data: [],
            });
        }

        // Lấy toàn bộ order_items của các đơn hàng vừa truy vấn
        const orderIds = orders.map((o) => o.id);
        const [itemRows] = await pool.query(
            `SELECT id, order_id, product_id, quantity, price
       FROM order_items
       WHERE order_id IN (?)
       ORDER BY id ASC`,
            [orderIds],
        );

        // Gom nhóm order_items theo order_id
        const itemsByOrderId = {};
        for (const item of itemRows) {
            if (!itemsByOrderId[item.order_id]) {
                itemsByOrderId[item.order_id] = [];
            }
            itemsByOrderId[item.order_id].push(item);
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
        console.error("getAllOrdersByStatus error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

// 2. Sửa đơn hàng
const updateOrder = async (req, res) => {
    try {
        const orderId = req.body.id;
        const {
            payment_status,
            status,
            payment_method,
            total_payment,
            receiver_name,
            receiver_phone,
            receiver_email,
            address,
            city,
            ward,
            notes,
        } = req.body;

        if (!orderId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id đơn hàng cần cập nhật.",
            });
        }

        // Kiểm tra đơn hàng tồn tại
        const [existingRows] = await pool.query("SELECT id FROM orders WHERE id = ? LIMIT 1", [
            orderId,
        ]);

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy đơn hàng.",
            });
        }

        // Kiểm tra các giá trị enum hợp lệ
        if (payment_status && !VALID_PAYMENT_STATUSES.includes(payment_status)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Trạng thái thanh toán không hợp lệ (Pending, Paid, Unpaid).",
            });
        }

        if (status && (!VALID_ORDER_STATUSES.includes(status) || status === "all")) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Trạng thái đơn hàng không hợp lệ.",
            });
        }

        if (payment_method && !VALID_PAYMENT_METHODS.includes(payment_method)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Phương thức thanh toán không hợp lệ (Online, Offline).",
            });
        }

        const totalPaymentVal =
            total_payment !== undefined && total_payment !== "" ? Number(total_payment) : null;

        if (totalPaymentVal !== null && (Number.isNaN(totalPaymentVal) || totalPaymentVal < 0)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Tổng tiền phải là số không âm.",
            });
        }

        // Cập nhật các trường từ form (không sửa created_at)
        await pool.query(
            `UPDATE orders
       SET payment_status = COALESCE(?, payment_status),
           status = COALESCE(?, status),
           payment_method = COALESCE(?, payment_method),
           total_payment = COALESCE(?, total_payment),
           receiver_name = COALESCE(?, receiver_name),
           receiver_phone = COALESCE(?, receiver_phone),
           receiver_email = ?,
           address = COALESCE(?, address),
           city = COALESCE(?, city),
           ward = COALESCE(?, ward),
           notes = ?
       WHERE id = ?`,
            [
                payment_status || null,
                status || null,
                payment_method || null,
                totalPaymentVal,
                receiver_name?.trim() || null,
                receiver_phone?.trim() || null,
                receiver_email?.trim() || null,
                address?.trim() || null,
                city?.trim() || null,
                ward?.trim() || null,
                notes?.trim() || null,
                orderId,
            ],
        );

        // Lấy lại đơn hàng vừa cập nhật kèm danh sách order_items
        const [updatedRows] = await pool.query("SELECT * FROM orders WHERE id = ? LIMIT 1", [
            orderId,
        ]);
        const [items] = await pool.query("SELECT * FROM order_items WHERE order_id = ?", [orderId]);

        return res.status(200).json({
            status: "success",
            data: {
                ...updatedRows[0],
                items,
            },
            message: "Cập nhật đơn hàng thành công.",
        });
    } catch (err) {
        console.error("updateOrder error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

// 3. Xóa đơn hàng
const deleteOrder = async (req, res) => {
    const connection = await pool.getConnection();

    try {
        const orderId = req.body.id;

        if (!orderId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id đơn hàng cần xóa.",
            });
        }

        const [existingRows] = await connection.query(
            "SELECT id FROM orders WHERE id = ? LIMIT 1",
            [orderId],
        );

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy đơn hàng.",
            });
        }

        await connection.beginTransaction();

        // Xóa các bản ghi order_items trước rồi mới xóa đơn hàng trong bảng orders
        await connection.query("DELETE FROM order_items WHERE order_id = ?", [orderId]);
        await connection.query("DELETE FROM orders WHERE id = ?", [orderId]);

        await connection.commit();

        return res.status(200).json({
            status: "success",
            message: "Xóa đơn hàng thành công.",
        });
    } catch (err) {
        await connection.rollback();
        console.error("deleteOrder error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    } finally {
        connection.release();
    }
};

// Sửa order_item (product_id, quantity, price) và tự động tính lại tổng tiền đơn
const updateOrderItem = async (req, res) => {
    const connection = await pool.getConnection();

    try {
        const itemId = req.body.id;
        const { product_id, quantity, price } = req.body;

        if (!itemId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id chi tiết đơn hàng cần sửa.",
            });
        }

        const qtyVal = quantity !== undefined && quantity !== "" ? Number(quantity) : null;
        const priceVal = price !== undefined && price !== "" ? Number(price) : null;

        if (qtyVal !== null && (!Number.isInteger(qtyVal) || qtyVal <= 0)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Số lượng phải là số nguyên lớn hơn 0.",
            });
        }

        if (priceVal !== null && (Number.isNaN(priceVal) || priceVal < 0)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Giá sản phẩm phải là số không âm.",
            });
        }

        // Kiểm tra order_item có tồn tại không
        const [existingRows] = await connection.query(
            "SELECT id, order_id FROM order_items WHERE id = ? LIMIT 1",
            [itemId],
        );

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy chi tiết đơn hàng.",
            });
        }

        const parentOrderId = existingRows[0].order_id;

        await connection.beginTransaction();

        // Cập nhật dòng order_item
        await connection.query(
            `UPDATE order_items
       SET product_id = COALESCE(?, product_id),
           quantity = COALESCE(?, quantity),
           price = COALESCE(?, price)
       WHERE id = ?`,
            [product_id || null, qtyVal, priceVal, itemId],
        );

        // Tính lại tổng tiền đơn hàng trong bảng orders
        const [sumRows] = await connection.query(
            `SELECT COALESCE(SUM(quantity * price), 0) AS new_total
       FROM order_items
       WHERE order_id = ?`,
            [parentOrderId],
        );

        const newTotal = Number(sumRows[0].new_total);

        await connection.query("UPDATE orders SET total_payment = ? WHERE id = ?", [
            newTotal,
            parentOrderId,
        ]);

        await connection.commit();

        const [updatedItemRows] = await pool.query(
            "SELECT id, order_id, product_id, quantity, price FROM order_items WHERE id = ? LIMIT 1",
            [itemId],
        );

        return res.status(200).json({
            status: "success",
            data: {
                item: updatedItemRows[0],
                total_payment: newTotal,
            },
            message: "Cập nhật chi tiết đơn hàng thành công.",
        });
    } catch (err) {
        await connection.rollback();
        console.error("updateOrderItem error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    } finally {
        connection.release();
    }
};

// Xóa order_item và tự động tính lại tổng tiền đơn
const deleteOrderItem = async (req, res) => {
    const connection = await pool.getConnection();

    try {
        const itemId = req.body.id;

        if (!itemId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id chi tiết đơn hàng cần xóa.",
            });
        }

        const [existingRows] = await connection.query(
            "SELECT id, order_id FROM order_items WHERE id = ? LIMIT 1",
            [itemId],
        );

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy chi tiết đơn hàng.",
            });
        }

        const parentOrderId = existingRows[0].order_id;

        await connection.beginTransaction();

        // Xóa dòng sản phẩm
        await connection.query("DELETE FROM order_items WHERE id = ?", [itemId]);

        // Tính lại tổng tiền đơn hàng còn lại
        const [sumRows] = await connection.query(
            `SELECT COALESCE(SUM(quantity * price), 0) AS new_total
       FROM order_items
       WHERE order_id = ?`,
            [parentOrderId],
        );

        const newTotal = Number(sumRows[0].new_total);

        await connection.query("UPDATE orders SET total_payment = ? WHERE id = ?", [
            newTotal,
            parentOrderId,
        ]);

        await connection.commit();

        return res.status(200).json({
            status: "success",
            data: {
                deleted_id: Number(itemId),
                order_id: parentOrderId,
                total_payment: newTotal,
            },
            message: "Xóa chi tiết đơn hàng thành công.",
        });
    } catch (err) {
        await connection.rollback();
        console.error("deleteOrderItem error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    } finally {
        connection.release();
    }
};

export {
    createOrder,
    getHistoryOrder,
    getUserOrderDetail,
    getAllOrdersByStatus,
    updateOrder,
    deleteOrder,
    updateOrderItem,
    deleteOrderItem,
};
