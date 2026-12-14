import { Router } from "express";
import { createOrder, getHistoryOrder } from "../controller/order.controller.js";
import { CreatePayment, receiveWebhook } from "../controller/payment.controller.js";
import { Verify } from "../middleware/verify.js";

const orderRouter = Router();

orderRouter.post("/order", Verify, createOrder);
orderRouter.get("/order/:phase", Verify, getHistoryOrder);

// ============================ Payment API ================================
orderRouter.post("/create_payment_url", Verify, CreatePayment);
orderRouter.post("/receive_webhook", receiveWebhook);

export default orderRouter;
