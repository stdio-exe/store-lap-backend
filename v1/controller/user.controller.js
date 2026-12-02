import pool from "../config/db.js";
import bcrypt from "bcrypt";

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

export { updateUserInfo, changePassword };
