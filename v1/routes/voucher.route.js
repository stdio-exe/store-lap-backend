import { Router } from "express";
import {
    applyVoucher,
    createVoucher,
    deleteVoucher,
    getAllVouchers,
    updateVoucher,
} from "../controller/voucher.controller.js";
import { Verify, VerifyAdmin } from "../middleware/verify.js";

const voucherRouter = Router();

voucherRouter.get("/admin/vouchers", Verify, VerifyAdmin, getAllVouchers);
voucherRouter.post("/admin/voucher", Verify, VerifyAdmin, createVoucher);
voucherRouter.put("/admin/voucher", Verify, VerifyAdmin, updateVoucher);
voucherRouter.delete("/admin/voucher", Verify, VerifyAdmin, deleteVoucher);
voucherRouter.post("/voucher/apply", Verify, applyVoucher);

export default voucherRouter;
