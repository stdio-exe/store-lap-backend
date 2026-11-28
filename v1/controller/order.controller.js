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
    } = req.body;

    if (!Array.isArray(cart_items) || cart_items.length === 0) {
        return res.status(400).json({
            status: "error",
            code: 400,
            message: "Cart items cannot be empty.",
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
                    throw new Error(`Product with id ${item.product_id} not found.`);
                }

                return {
                    ...item,
                    product: rows[0],
                };
            }),
        );

        const totalPayment = products.reduce((sum, item) => {
            return sum + Number(item.product.price) * Number(item.quantity);
        }, 0);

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
            message: "Order has been successfully created.",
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
