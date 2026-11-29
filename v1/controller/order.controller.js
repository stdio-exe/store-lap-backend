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
            message: "Rỏ hàng không được để trống.",
        });
    }

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const products = await Promise.all(
            cart_items.map(async (item) => {
                const [rows] = await connection.query(
                    "SELECT * FROM products WHERE id = ? LIMIT 1",
                    [item.product_id],
                );

                if (rows.length === 0) {
                    throw new Error(`Không tìm thấy sản phẩm có id ${item.product_id}`);
                }

                return {
                    ...item,
                    product: rows[0],
                };
            }),
        );

        const subTotal = products.reduce((sum, item) => {
            return sum + Number(item.product.price) * Number(item.quantity);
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
            Number(item.quantity),
            Number(item.product.price),
        ]);

        await connection.query(
            "INSERT INTO order_items (order_id, product_id, quantity, price) VALUES ?",
            [orderItemValues],
        );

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

export { createOrder };
