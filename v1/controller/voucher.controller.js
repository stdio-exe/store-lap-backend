import pool from "../config/db.js";

const applyVoucher = async (req, res) => {
    try {
        const { voucher_code, price } = req.body;
        const orderPrice = Number(price);

        if (!voucher_code || !String(voucher_code).trim()) {
            return res.status(400).json({
                status: "error",
                message: "Vui lòng nhập mã giảm giá.",
            });
        }

        if (Number.isNaN(orderPrice) || orderPrice <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Giá trị đơn hàng không hợp lệ.",
            });
        }

        const cleanCode = String(voucher_code).trim().toUpperCase();

        const [rows] = await pool.query("SELECT * FROM vouchers WHERE UPPER(code) = ? LIMIT 1", [
            cleanCode,
        ]);

        if (rows.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "Mã giảm giá không tồn tại.",
            });
        }

        const voucher = rows[0];
        const now = new Date();

        if (Number(voucher.is_active) !== 1) {
            return res.status(400).json({
                status: "error",
                message: "Mã giảm giá hiện đang tạm khóa.",
            });
        }

        if (now < new Date(voucher.start_date)) {
            return res.status(400).json({
                status: "error",
                message: "Mã giảm giá chưa đến thời gian sử dụng.",
            });
        }

        if (now > new Date(voucher.end_date)) {
            return res.status(400).json({
                status: "error",
                message: "Mã giảm giá đã hết hạn.",
            });
        }

        if (Number(voucher.used_count) >= Number(voucher.usage_limit)) {
            return res.status(400).json({
                status: "error",
                message: "Mã giảm giá đã hết lượt sử dụng.",
            });
        }

        const minOrderValue = Number(voucher.min_order_value);
        if (orderPrice < minOrderValue) {
            return res.status(400).json({
                status: "error",
                message: `Đơn hàng cần đạt tối thiểu ${minOrderValue.toLocaleString("vi-VN")}đ để áp dụng mã này.`,
            });
        }

        let discountAmount = 0;
        const discountValue = Number(voucher.discount_value);

        if (voucher.discount_type === "fixed") {
            discountAmount = discountValue;
        } else if (voucher.discount_type === "percent") {
            discountAmount = Math.floor((orderPrice * discountValue) / 100);

            // Giới hạn mức giảm tối đa nếu có cấu hình max_discount
            if (voucher.max_discount !== null && discountAmount > Number(voucher.max_discount)) {
                discountAmount = Number(voucher.max_discount);
            }
        }

        if (discountAmount > orderPrice) {
            discountAmount = orderPrice;
        }

        const finalPrice = orderPrice - discountAmount;

        return res.status(200).json({
            status: "success",
            message: "Áp dụng mã giảm giá thành công.",
            data: {
                voucher_code: voucher.code,
                discount_type: voucher.discount_type,
                discount_value: discountValue,
                original_price: orderPrice,
                discount_amount: discountAmount,
                final_price: finalPrice,
            },
        });
    } catch (error) {
        return res.status(500).json({
            status: "error",
            message: "Lỗi khi kiểm tra mã giảm giá.",
            error: error.message,
        });
    }
};

export { applyVoucher };
