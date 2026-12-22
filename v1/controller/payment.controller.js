import pool from "../config/db.js";
import { PayOS } from "@payos/node";
import { API_KEY, CHECKSUM_KEY, CLIENT_ID, FRONTEND_PROD_URL } from "../config/index.js";
import { isValidData } from "../utils/payOSChecksum.js";

const CreatePayment = async (req, res) => {
    try {
        const payOS = new PayOS({
            clientId: CLIENT_ID,
            apiKey: API_KEY,
            checksumKey: CHECKSUM_KEY,
        });

        const { orderId } = req.body;

        const [orders] = await pool.query("SELECT * FROM orders WHERE order_id = ? LIMIT 1", [
            orderId,
        ]);

        if (orders.length === 0) {
            return res.status(404).json({
                status: "failed",
                message: "Không tìm thấy order.",
            });
        }

        const order = orders[0];
        const currentUserId = req.user?.id;

        if (
            (order.payment_status !== "Unpaid" && order.payment_status !== "Pending") ||
            Number(currentUserId) !== Number(order.user_id)
        ) {
            return res.status(403).json({
                status: "failed",
                message: "Invalid",
            });
        }

        const orderData = {
            orderCode: Number(order.order_id),
            amount: Number(order.total_payment),
            description: `TT ${order.order_id}`,
            returnUrl: `${FRONTEND_PROD_URL}/`,
            cancelUrl: `${FRONTEND_PROD_URL}/`,
            expiredAt: Math.floor(Date.now() / 1000) + 300,
        };

        const paymentLinkResponse = await payOS.paymentRequests.create(orderData);

        let existingOrders = [];
        let randomOrderId = null;
        do {
            randomOrderId = Math.floor(1000000000 + Math.random() * 9000000000);
            const [rows] = await pool.query("SELECT id FROM orders WHERE order_id = ? LIMIT 1", [
                randomOrderId,
            ]);
            existingOrders = rows;
        } while (existingOrders.length > 0);

        await pool.query(
            `UPDATE orders 
                SET order_id = ?, payment_id = ?, payment_status = ?, paymentLinkId = ?
                WHERE id = ?`,
            [randomOrderId, order.order_id, "Pending", paymentLinkResponse.paymentLinkId, order.id],
        );

        res.json({
            checkoutUrl: paymentLinkResponse.checkoutUrl,
        });
    } catch (error) {
        console.error(error);
        res.status(500).send("Something went error");
    }
};

const receiveWebhook = async (req, res) => {
    try {
        if (!isValidData(req.body?.data, req.body?.signature, CHECKSUM_KEY)) {
            return res.status(200).json({ message: "Fail checksum" });
        }

        const { paymentLinkId, amount } = req.body.data || {};

        const [orders] = await pool.query("SELECT * FROM orders WHERE paymentLinkId = ? LIMIT 1", [
            paymentLinkId,
        ]);

        if (orders.length === 0) {
            return res.status(200).json({
                message: "Không tìm thấy order.",
            });
        }

        const order = orders[0];
        if (req.query.cancel === "true") {
            await pool.query("UPDATE orders SET status = 'cancelled' WHERE id = ?", [order.id]);

            return res.status(200).json({ message: "Payment cancelled" });
        }

        if (order.payment_status === "Paid") {
            return res.status(200).json({
                message: "Already processed",
            });
        }

        let newPaymentStatus = "Unpaid";
        let newStatus = order.status;

        if (
            order.payment_status === "Pending" &&
            req.body.code == "00" &&
            req.body.desc == "success"
        ) {
            if (Number(order.total_payment) === Number(amount)) {
                newPaymentStatus = "Paid";
                newStatus = "pending_confirmation";
            }
        }

        await pool.query("UPDATE orders SET payment_status = ?, status = ? WHERE id = ?", [
            newPaymentStatus,
            newStatus,
            order.id,
        ]);

        return res.status(200).json({
            message: "Payment completed",
        });
    } catch (error) {
        console.error("Webhook error:", error);
        return res.status(500).json({
            message: "Internal server error",
        });
    }
};

export { CreatePayment, receiveWebhook };
