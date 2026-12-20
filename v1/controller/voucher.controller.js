import pool from "../config/db.js";

const VALID_DISCOUNT_TYPES = ["percent", "fixed"];

const formatDateTime = (value, isEndOfDay = false) => {
    if (!value) return null;
    const trimmed = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return `${trimmed} ${isEndOfDay ? "23:59:59" : "00:00:00"}`;
    }
    return trimmed;
};

const getAllVouchers = async (req, res) => {
    try {
        const [vouchers] = await pool.query(
            `SELECT id, code, discount_type, discount_value, max_discount, min_order_value,
              usage_limit, used_count, start_date, end_date, is_active, created_at
       FROM vouchers
       ORDER BY id DESC`,
        );

        return res.status(200).json({
            status: "success",
            data: vouchers,
        });
    } catch (err) {
        console.error("getAllVouchers error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const createVoucher = async (req, res) => {
    try {
        const {
            code,
            discount_type,
            discount_value,
            max_discount,
            min_order_value,
            usage_limit,
            used_count,
            start_date,
            end_date,
            is_active,
        } = req.body;

        if (
            !code?.trim() ||
            !discount_type ||
            discount_value === undefined ||
            !start_date ||
            !end_date
        ) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message:
                    "Vui lòng nhập đầy đủ mã voucher, loại, giá trị giảm, ngày bắt đầu và ngày kết thúc.",
            });
        }

        const normalizedCode = code.trim().toUpperCase();

        if (!VALID_DISCOUNT_TYPES.includes(discount_type)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Loại voucher chỉ chấp nhận 'percent' hoặc 'fixed'.",
            });
        }

        const discountVal = Number(discount_value);
        if (Number.isNaN(discountVal) || discountVal <= 0) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Giá trị giảm phải lớn hơn 0.",
            });
        }

        if (discount_type === "percent" && discountVal > 100) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Giá trị giảm theo phần trăm không được vượt quá 100.",
            });
        }

        const startDateTime = formatDateTime(start_date, false);
        const endDateTime = formatDateTime(end_date, true);
        if (new Date(endDateTime) < new Date(startDateTime)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.",
            });
        }

        const [existing] = await pool.query("SELECT id FROM vouchers WHERE code = ? LIMIT 1", [
            normalizedCode,
        ]);

        if (existing.length > 0) {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Mã voucher đã tồn tại.",
            });
        }

        const maxDiscountVal =
            discount_type === "fixed" ||
            max_discount === "" ||
            max_discount === null ||
            max_discount === undefined
                ? null
                : Number(max_discount);

        const [result] = await pool.query(
            `INSERT INTO vouchers (
        code, discount_type, discount_value, max_discount, min_order_value,
        usage_limit, used_count, start_date, end_date, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                normalizedCode,
                discount_type,
                discountVal,
                maxDiscountVal,
                min_order_value !== undefined && min_order_value !== ""
                    ? Number(min_order_value)
                    : 0,
                usage_limit !== undefined && usage_limit !== "" ? Number(usage_limit) : 1,
                used_count !== undefined && used_count !== "" ? Number(used_count) : 0,
                startDateTime,
                endDateTime,
                is_active !== undefined && is_active !== "" ? Number(is_active) : 1,
            ],
        );

        const [rows] = await pool.query("SELECT * FROM vouchers WHERE id = ? LIMIT 1", [
            result.insertId,
        ]);

        return res.status(201).json({
            status: "success",
            data: rows[0],
            message: "Thêm voucher thành công.",
        });
    } catch (err) {
        console.error("createVoucher error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const updateVoucher = async (req, res) => {
    try {
        const voucherId = req.body.id;
        const {
            code,
            discount_type,
            discount_value,
            max_discount,
            min_order_value,
            usage_limit,
            used_count,
            start_date,
            end_date,
            is_active,
        } = req.body;

        if (!voucherId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id voucher cần cập nhật.",
            });
        }

        const [existingRows] = await pool.query("SELECT id FROM vouchers WHERE id = ? LIMIT 1", [
            voucherId,
        ]);

        if (existingRows.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy voucher.",
            });
        }

        if (
            !code?.trim() ||
            !discount_type ||
            discount_value === undefined ||
            !start_date ||
            !end_date
        ) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message:
                    "Vui lòng nhập đầy đủ mã voucher, loại, giá trị giảm, ngày bắt đầu và ngày kết thúc.",
            });
        }

        const normalizedCode = code.trim().toUpperCase();

        if (!VALID_DISCOUNT_TYPES.includes(discount_type)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Loại voucher chỉ chấp nhận 'percent' hoặc 'fixed'.",
            });
        }

        const discountVal = Number(discount_value);
        if (Number.isNaN(discountVal) || discountVal <= 0) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Giá trị giảm phải lớn hơn 0.",
            });
        }

        if (discount_type === "percent" && discountVal > 100) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Giá trị giảm theo phần trăm không được vượt quá 100.",
            });
        }

        const startDateTime = formatDateTime(start_date, false);
        const endDateTime = formatDateTime(end_date, true);
        if (new Date(endDateTime) < new Date(startDateTime)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.",
            });
        }

        const [duplicate] = await pool.query(
            "SELECT id FROM vouchers WHERE code = ? AND id != ? LIMIT 1",
            [normalizedCode, voucherId],
        );

        if (duplicate.length > 0) {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Mã voucher đã được sử dụng.",
            });
        }

        const maxDiscountVal =
            discount_type === "fixed" ||
            max_discount === "" ||
            max_discount === null ||
            max_discount === undefined
                ? null
                : Number(max_discount);

        await pool.query(
            `UPDATE vouchers
       SET code = ?, discount_type = ?, discount_value = ?, max_discount = ?,
           min_order_value = ?, usage_limit = ?, used_count = ?,
           start_date = ?, end_date = ?, is_active = ?
       WHERE id = ?`,
            [
                normalizedCode,
                discount_type,
                discountVal,
                maxDiscountVal,
                min_order_value !== undefined && min_order_value !== ""
                    ? Number(min_order_value)
                    : 0,
                usage_limit !== undefined && usage_limit !== "" ? Number(usage_limit) : 1,
                used_count !== undefined && used_count !== "" ? Number(used_count) : 0,
                startDateTime,
                endDateTime,
                is_active !== undefined && is_active !== "" ? Number(is_active) : 1,
                voucherId,
            ],
        );

        const [updatedRows] = await pool.query("SELECT * FROM vouchers WHERE id = ? LIMIT 1", [
            voucherId,
        ]);

        return res.status(200).json({
            status: "success",
            data: updatedRows[0],
            message: "Cập nhật voucher thành công.",
        });
    } catch (err) {
        console.error("updateVoucher error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const deleteVoucher = async (req, res) => {
    try {
        const voucherId = req.body.id;

        if (!voucherId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id voucher cần xóa.",
            });
        }

        const [existing] = await pool.query("SELECT id FROM vouchers WHERE id = ? LIMIT 1", [
            voucherId,
        ]);

        if (existing.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy voucher.",
            });
        }

        await pool.query("DELETE FROM vouchers WHERE id = ?", [voucherId]);

        return res.status(200).json({
            status: "success",
            message: "Xóa voucher thành công.",
        });
    } catch (err) {
        if (err.code === "ER_ROW_IS_REFERENCED_2") {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Không thể xóa voucher vì đã được liên kết với dữ liệu khác.",
            });
        }

        console.error("deleteVoucher error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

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

export { getAllVouchers, createVoucher, updateVoucher, deleteVoucher, applyVoucher };
