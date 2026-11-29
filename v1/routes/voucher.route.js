import { Router } from "express";
import { applyVoucher } from "../controller/voucher.controller.js";

const voucherRouter = Router();

voucherRouter.post("/voucher/apply", applyVoucher);

export default voucherRouter;
