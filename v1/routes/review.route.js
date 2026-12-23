import { Router } from "express";
import {
    createReview,
    deleteReview,
    getReviewsByProduct,
} from "../controller/review.controller.js";
import { Verify } from "../middleware/verify.js";

const reviewRouter = Router();

reviewRouter.get("/reviews", getReviewsByProduct); // public, hỗ trợ ?page=1&limit=5
reviewRouter.post("/review", Verify, createReview); // Cần đăng nhập (Verify)
reviewRouter.delete("/review", Verify, deleteReview); // Cần đăng nhập (Verify)

export default reviewRouter;
