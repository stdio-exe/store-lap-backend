import { Router } from "express";
import { getProductById, getProducts } from "../controller/product.controller.js";

const productRouter = Router();

productRouter.get("/product/filter/:category", getProducts);
productRouter.get("/product/:sku", getProductById);

export default productRouter;
