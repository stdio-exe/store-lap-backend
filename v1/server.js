import express from "express";
import authRouter from "./routes/auth.route.js";
import { FRONTEND_DEV_URL, FRONTEND_PROD_URL, NODE_ENV } from "./config/index.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import productRouter from "./routes/product.route.js";
import orderRouter from "./routes/order.route.js";
import voucherRouter from "./routes/voucher.route.js";
import userRouter from "./routes/user.route.js";

const app = express();
app.use(
    cors({
        origin: `${NODE_ENV === "development" ? FRONTEND_DEV_URL : FRONTEND_PROD_URL}`,
        credentials: true,
    }),
);
app.disable("x-powered-by");
app.use(cookieParser());
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.use("/api", authRouter);
app.use("/api", productRouter);
app.use("/api", voucherRouter);
app.use("/api", orderRouter);
app.use("/api", userRouter);

// === 5 - START UP SERVER ===
app.listen(8080, () => console.log(`Server running on ${8080}`));
