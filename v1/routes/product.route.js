import { Router } from "express";
import {
    createProduct,
    deleteProduct,
    getProductById,
    getProducts,
    updateProduct,
} from "../controller/product.controller.js";
import { Verify, VerifyAdmin } from "../middleware/verify.js";
import multer from "multer";

const upload = multer({ dest: "uploads/" });

const productRouter = Router();

productRouter.get("/product/filter/:category", getProducts);
productRouter.get("/product/:sku", getProductById);
productRouter.post("/admin/product", Verify, VerifyAdmin, upload.array("images"), createProduct);
productRouter.put("/admin/product", Verify, VerifyAdmin, upload.array("images"), updateProduct);
productRouter.delete("/admin/product", Verify, VerifyAdmin, deleteProduct);

export default productRouter;
