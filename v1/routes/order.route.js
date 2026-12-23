import { Router } from "express";
import {
    createOrder,
    deleteOrder,
    deleteOrderItem,
    getAllOrdersByStatus,
    getHistoryOrder,
    getUserOrderDetail,
    updateOrder,
    updateOrderItem,
} from "../controller/order.controller.js";
import { CreatePayment, receiveWebhook } from "../controller/payment.controller.js";
import { Verify, VerifyAdmin } from "../middleware/verify.js";

const orderRouter = Router();

orderRouter.post("/order", Verify, createOrder);
orderRouter.get("/order/:phase", Verify, getHistoryOrder);
orderRouter.get("/order/detail/:orderId", Verify, getUserOrderDetail);

// ============================ Payment API ================================
orderRouter.post("/create_payment_url", Verify, CreatePayment);
orderRouter.post("/receive_webhook", receiveWebhook);

// ============================ Admin API ================================
orderRouter.get("/admin/orders/:status", Verify, VerifyAdmin, getAllOrdersByStatus);
orderRouter.put("/admin/order", Verify, VerifyAdmin, updateOrder);
orderRouter.delete("/admin/order", Verify, VerifyAdmin, deleteOrder);
orderRouter.put("/admin/order-item", Verify, VerifyAdmin, updateOrderItem);
orderRouter.delete("/admin/order-item", Verify, VerifyAdmin, deleteOrderItem);

export default orderRouter;
