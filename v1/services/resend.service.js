import {
    FRONTEND_DEV_URL,
    FRONTEND_PROD_URL,
    NODE_ENV,
    RESET_PASSWORD_TOKEN,
} from "../config/index.js";
import { v4 as uuidv4 } from "uuid";
import bcrypt from "bcrypt";
import pool from "../config/db.js";
import resend from "../config/resend.js";
import jwt from "jsonwebtoken";

const sendVerificationEmail = async (_id, email) => {
    try {
        // Kiểm tra và xóa bản ghi xác thực cũ của userId
        await pool.query("DELETE FROM userverification WHERE userId = ?", [_id]);

        const url = NODE_ENV === "development" ? FRONTEND_DEV_URL : FRONTEND_PROD_URL;
        const uniqueStr = uuidv4();

        const mailOptions = {
            from: "Acme <onboarding@resend.dev>",
            to: email,
            subject: "Xác thực tài khoản của bạn",
            html: `<p>Xác thực tài khoản để hoàn tất quá trình đăng ký và đăng nhập vào tài khoản của bạn.</p>
             <p>Link này <b>hết hạn sau 15 phút</b>.</p>
             <p>Nhấn <a href="${url}/verify/${_id}/${uniqueStr}">vào đây</a> để tiếp tục.</p>`,
        };

        // Hash chuỗi uniqueStr bằng bcrypt
        const hashUniqueStr = await bcrypt.hash(uniqueStr, 10);

        // Tính thời gian hết hạn (15 phút sau)
        const expireDate = new Date(Date.now() + 15 * 60 * 1000);

        // Lưu thông tin xác thực vào bảng userverification
        await pool.query(
            "INSERT INTO userverification (userId, uniqueStr, expireDate) VALUES (?, ?, ?)",
            [_id, hashUniqueStr, expireDate],
        );

        // Gửi email qua Resend
        await resend.emails.send(mailOptions);
        console.log("Gửi email xác thực thành công!");
    } catch (error) {
        console.error("Lỗi khi gửi email xác thực:", error);
    }
};

const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;
        const url = NODE_ENV === "development" ? FRONTEND_DEV_URL : FRONTEND_PROD_URL;

        const [rows] = await pool.query(
            "SELECT id, email, verified FROM users WHERE email = ? LIMIT 1",
            [email],
        );

        const user = rows[0];

        if (!user || Number(user.verified) !== 1) {
            return res.status(404).json({
                status: "failed",
                message: "Không tìm thấy người dùng hoặc tài khoản chưa được xác thực",
            });
        }

        const token = jwt.sign({ id: user.id }, RESET_PASSWORD_TOKEN, {
            expiresIn: "15m",
        });
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

        await pool.query(
            "UPDATE users SET passwordResetToken = ?, passwordResetExpires = ? WHERE id = ?",
            [token, expiresAt, user.id],
        );

        const mailOptions = {
            from: "Acme <onboarding@resend.dev>",
            to: user.email,
            subject: "Yêu cầu đặt lại mật khẩu",
            html: `<p>Bạn đã yêu cầu đặt lại mật khẩu. Nhấn vào liên kết bên dưới để đặt lại mật khẩu của bạn:</p>
                    <p>Liên kết này <b>hết hạn sau 15 phút</b>.</p>
                    <p>Nhấn <a href=${url + "/reset-password/" + token}>vào đây</a> để tiếp tục.</p>`,
        };

        try {
            const info = await resend.emails.send(mailOptions);
            return res.json({
                status: "success",
                message: "Email đặt lại mật khẩu đã được gửi thành công",
            });
        } catch (err) {
            console.error("Failed to send password reset email:", err);
            return res.status(500).json({
                status: "failed",
                message: "Không thể gửi email đặt lại mật khẩu. Vui lòng thử lại sau.",
            });
        }
    } catch (err) {
        console.error("Forgot password error:", err);
        return res.status(500).json({
            status: "failed",
            message: err.message,
        });
    }
};

const resetPassword = async (req, res) => {
    try {
        const token = req.params.token;
        const { password } = req.body;

        let decodedToken;
        try {
            decodedToken = jwt.verify(token, RESET_PASSWORD_TOKEN);
        } catch (err) {
            return res.status(401).json({
                status: "failed",
                message: "Reset password token không hợp lệ hoặc đã hết hạn",
            });
        }

        const [rows] = await pool.query(
            `SELECT id, email FROM users 
            WHERE id = ? 
            AND passwordResetToken = ? 
            AND passwordResetExpires > NOW() 
             LIMIT 1`,
            [decodedToken.id, token],
        );

        const user = rows[0];

        if (!user) {
            return res.status(401).json({
                status: "failed",
                message: "Reset password token không hợp lệ hoặc đã hết hạn",
            });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        await pool.query(
            `UPDATE users 
            SET password = ?, passwordResetToken = NULL, passwordResetExpires = NULL 
             WHERE id = ?`,
            [hashedPassword, user.id],
        );

        const mailOptions = {
            from: "Acme <onboarding@resend.dev>",
            to: user.email,
            subject: "Xác nhận đổi mật khẩu thành công",
            html: `
                <p>Mật khẩu của bạn đã được đặt lại thành công. Nếu bạn không thực hiện yêu cầu này, vui lòng liên hệ với chúng tôi ngay lập tức.</p>
            `,
        };

        try {
            const info = await resend.emails.send(mailOptions);
            return res.json({ status: "success", message: "Đổi mật khẩu thành công" });
        } catch (err) {
            console.error("Failed to send password reset confirmation email:", err);
            return res.status(500).json({
                status: "failed",
                message: "Không thể gửi email xác nhận đổi mật khẩu. Vui lòng thử lại sau.",
            });
        }
    } catch (err) {
        console.error("Reset password error:", err);
        return res.status(500).json({
            status: "failed",
            message: err.message,
        });
    }
};

export { sendVerificationEmail, forgotPassword, resetPassword };
