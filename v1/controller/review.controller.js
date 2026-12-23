import pool from "../config/db.js";

// 1. Tạo đánh giá mới (yêu cầu đăng nhập)
const createReview = async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({
                status: "error",
                code: 401,
                message: "Bạn cần đăng nhập để gửi đánh giá.",
            });
        }

        const productId = req.body.product_id;
        const { name, phone, rating, content } = req.body;

        if (!productId || !name?.trim() || !phone?.trim() || rating === undefined) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Vui lòng nhập đầy đủ sản phẩm, họ tên, số điện thoại và số sao đánh giá.",
            });
        }

        const ratingNum = Number(rating);
        if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Số sao đánh giá phải là số nguyên từ 1 đến 5.",
            });
        }

        // Kiểm tra sản phẩm tồn tại
        const [products] = await pool.query("SELECT id FROM products WHERE id = ? LIMIT 1", [
            productId,
        ]);

        if (products.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy sản phẩm.",
            });
        }

        const [result] = await pool.query(
            `INSERT INTO reviews (product_id, user_id, name, phone, rating, content)
       VALUES (?, ?, ?, ?, ?, ?)`,
            [
                Number(productId),
                userId,
                name.trim(),
                phone.trim(),
                ratingNum,
                content?.trim() || null,
            ],
        );

        const [rows] = await pool.query(
            `SELECT id, product_id, user_id, name, phone, rating, content, created_at
       FROM reviews
       WHERE id = ? LIMIT 1`,
            [result.insertId],
        );

        return res.status(201).json({
            status: "success",
            data: rows[0],
            message: "Gửi đánh giá thành công.",
        });
    } catch (err) {
        console.error("createReview error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

// 2. Lấy danh sách đánh giá theo sản phẩm (kèm thống kê sao & phân trang)
const getReviewsByProduct = async (req, res) => {
    try {
        const productId = req.query.product_id;

        if (!productId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu product_id.",
            });
        }

        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.max(1, Number(req.query.limit) || 5);
        const offset = (page - 1) * limit;

        // Lấy thống kê tổng quan (điểm trung bình, tổng lượt, số lượng từng mức sao)
        const [statsRows] = await pool.query(
            `SELECT
        COUNT(*) AS total,
        ROUND(COALESCE(AVG(rating), 0), 1) AS average,
        SUM(CASE WHEN rating = 5 THEN 1 ELSE 0 END) AS star_5,
        SUM(CASE WHEN rating = 4 THEN 1 ELSE 0 END) AS star_4,
        SUM(CASE WHEN rating = 3 THEN 1 ELSE 0 END) AS star_3,
        SUM(CASE WHEN rating = 2 THEN 1 ELSE 0 END) AS star_2,
        SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END) AS star_1
       FROM reviews
       WHERE product_id = ?`,
            [productId],
        );

        const stats = statsRows[0];
        const total = Number(stats.total) || 0;
        const toPercent = (count) =>
            total === 0 ? 0 : Number(((Number(count) / total) * 100).toFixed(1));

        // Lấy danh sách review theo trang mới nhất trước
        const [reviews] = await pool.query(
            `SELECT id, product_id, user_id, name, phone, rating, content, created_at
       FROM reviews
       WHERE product_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
            [productId, limit, offset],
        );

        return res.status(200).json({
            status: "success",
            data: reviews,
            summary: {
                total,
                average: Number(stats.average) || 0,
                breakdown: [5, 4, 3, 2, 1].map((star) => ({
                    star,
                    count: Number(stats[`star_${star}`]) || 0,
                    percent: toPercent(stats[`star_${star}`]),
                })),
            },
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (err) {
        console.error("getReviewsByProduct error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

// 3. Xóa đánh giá của chính user đang đăng nhập
const deleteReview = async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({
                status: "error",
                code: 401,
                message: "Bạn cần đăng nhập để xóa đánh giá.",
            });
        }

        const reviewId = req.body.review_id;
        if (!reviewId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id đánh giá cần xóa.",
            });
        }

        // Chỉ xóa khi đúng id đánh giá VÀ đúng chủ sở hữu (user_id)
        const [result] = await pool.query("DELETE FROM reviews WHERE id = ? AND user_id = ?", [
            reviewId,
            userId,
        ]);

        if (result.affectedRows === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy đánh giá hoặc bạn không có quyền xóa đánh giá này.",
            });
        }

        return res.status(200).json({
            status: "success",
            message: "Xóa đánh giá thành công.",
        });
    } catch (err) {
        console.error("deleteReview error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

export { createReview, getReviewsByProduct, deleteReview };
