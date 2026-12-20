import pool from "../config/db.js";
import bcrypt from "bcrypt";

const getAllUsers = async (req, res) => {
    try {
        const [users] = await pool.query(
            `SELECT id, fullName, phone, address, email, verified, role, lastActive, city, ward
            FROM users
            ORDER BY id DESC`,
        );

        return res.status(200).json({
            status: "success",
            data: users,
        });
    } catch (err) {
        console.error("getAllUsers error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};
const createUser = async (req, res) => {
    try {
        const { fullName, phone, address, email, password, role } = req.body;

        if (!fullName?.trim() || !email?.trim() || !password) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Vui lòng nhập đầy đủ họ tên, email và mật khẩu.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const userRole = role?.trim() || "User";

        if (userRole.length > 10) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Role không hợp lệ (tối đa 10 ký tự).",
            });
        }

        const [existingUsers] = await pool.query(
            "SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1",
            [normalizedEmail],
        );

        if (existingUsers.length > 0) {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Email đã tồn tại trong hệ thống.",
            });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const [result] = await pool.query(
            `INSERT INTO users (fullName, phone, address, email, password, verified, role)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                fullName.trim(),
                phone?.trim() || null,
                address?.trim() || null,
                normalizedEmail,
                hashedPassword,
                1,
                userRole,
            ],
        );

        const [rows] = await pool.query(
            `SELECT id, fullName, phone, address, email, verified, role, lastActive, city, ward
            FROM users
            WHERE id = ? LIMIT 1`,
            [result.insertId],
        );

        return res.status(201).json({
            status: "success",
            data: rows[0],
            message: "Thêm người dùng thành công.",
        });
    } catch (err) {
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const updateUser = async (req, res) => {
    try {
        const { userId, fullName, phone, address, email, password, role } = req.body;

        if (!userId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id người dùng cần cập nhật.",
            });
        }

        const [existingUsers] = await pool.query("SELECT id FROM users WHERE id = ? LIMIT 1", [
            userId,
        ]);

        if (existingUsers.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy người dùng.",
            });
        }

        if (!fullName?.trim() || !email?.trim()) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Vui lòng nhập đầy đủ họ tên và email.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const userRole = role?.trim() || "User";

        if (userRole.length > 10) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Role không hợp lệ (tối đa 10 ký tự).",
            });
        }

        const [duplicateEmail] = await pool.query(
            "SELECT id FROM users WHERE LOWER(email) = ? AND id != ? LIMIT 1",
            [normalizedEmail, userId],
        );

        if (duplicateEmail.length > 0) {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Email đã được sử dụng bởi tài khoản khác.",
            });
        }

        const updateFields = ["fullName = ?", "phone = ?", "address = ?", "email = ?", "role = ?"];
        const updateValues = [
            fullName.trim(),
            phone?.trim() || null,
            address?.trim() || null,
            normalizedEmail,
            userRole,
        ];

        if (password && password.trim() !== "") {
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);
            updateFields.push("password = ?");
            updateValues.push(hashedPassword);
        }

        updateValues.push(userId);

        await pool.query(`UPDATE users SET ${updateFields.join(", ")} WHERE id = ?`, updateValues);

        const [updatedRows] = await pool.query(
            `SELECT id, fullName, phone, address, email, verified, role, lastActive, city, ward
            FROM users
            WHERE id = ? LIMIT 1`,
            [userId],
        );

        return res.status(200).json({
            status: "success",
            data: updatedRows[0],
            message: "Cập nhật người dùng thành công.",
        });
    } catch (err) {
        if (err.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Email đã được sử dụng bởi tài khoản khác.",
            });
        }

        console.error("updateUser error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const deleteUser = async (req, res) => {
    try {
        const { userId } = req.body;
        const currentUserId = req.user?.id;

        if (!userId) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Thiếu id người dùng cần xóa.",
            });
        }

        if (String(userId) === String(currentUserId)) {
            return res.status(400).json({
                status: "error",
                code: 400,
                message: "Bạn không thể tự xóa tài khoản đang đăng nhập.",
            });
        }

        const [existingUsers] = await pool.query("SELECT id FROM users WHERE id = ? LIMIT 1", [
            userId,
        ]);

        if (existingUsers.length === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Không tìm thấy người dùng.",
            });
        }

        await pool.query("DELETE FROM users WHERE id = ?", [userId]);

        return res.status(200).json({
            status: "success",
            message: "Xóa người dùng thành công.",
        });
    } catch (err) {
        if (err.code === "ER_ROW_IS_REFERENCED_2") {
            return res.status(409).json({
                status: "error",
                code: 409,
                message: "Không thể xóa người dùng vì đã có đơn hàng hoặc dữ liệu liên quan.",
            });
        }

        console.error("deleteUser error:", err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const updateUserInfo = async (req, res) => {
    const { id, fullName, phone, address, city, ward } = req.body;

    if (!id) {
        return res.status(400).json({
            status: "error",
            code: 400,
            message: "Yêu cầu id người dùng để cập nhật thông tin",
        });
    }

    try {
        const [result] = await pool.query(
            `UPDATE users 
            SET fullName = ?, phone = ?, address = ?, city = ?, ward = ? 
            WHERE id = ?`,
            [fullName, phone, address || null, city || null, ward || null, id],
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                status: "error",
                code: 404,
                message: "Người dùng không tồn tại",
            });
        }

        const [rows] = await pool.query(
            `SELECT id, fullName, phone, address, city, ward, email, verified, role, lastActive 
            FROM users 
            WHERE id = ? LIMIT 1`,
            [id],
        );

        return res.status(200).json({
            status: "success",
            data: rows[0],
            message: "Cập nhật thông tin người dùng thành công",
        });
    } catch (err) {
        console.log(err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

const changePassword = async (req, res) => {
    const { oldPassword, newPassword } = req.body;

    if (!oldPassword || !newPassword) {
        return res.status(400).json({
            status: "failed",
            data: [],
            message: "Vui lòng cung cấp mật khẩu cũ và mật khẩu mới.",
        });
    }

    try {
        const userId = req.user?.id;

        const [rows] = await pool.query("SELECT id, password FROM users WHERE id = ? LIMIT 1", [
            userId,
        ]);

        const user = rows[0];
        if (!user) {
            return res.status(404).json({
                status: "failed",
                data: [],
                message: "Người dùng không tồn tại.",
            });
        }

        const isPasswordValid = await bcrypt.compare(oldPassword, user.password);
        if (!isPasswordValid) {
            return res.status(400).json({
                status: "failed",
                data: [],
                message: "Mật khẩu cũ không đúng.",
            });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await pool.query("UPDATE users SET password = ? WHERE id = ?", [hashedPassword, user.id]);

        return res.status(200).json({
            status: "success",
            message: "Thay đổi mật khẩu thành công.",
        });
    } catch (err) {
        console.log(err);
        return res.status(500).json({
            status: "error",
            code: 500,
            message: "Internal Server Error",
        });
    }
};

export { updateUserInfo, getAllUsers, changePassword, createUser, updateUser, deleteUser };
