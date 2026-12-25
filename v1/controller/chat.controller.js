import crypto from "crypto";
import pool from "../config/db.js";
import { GOOGLE_GEMINI_API_KEY } from "../config/index.js";
import jwt from "jsonwebtoken";
import { SECRET_ACCESS_TOKEN } from "../config/index.js";

const isProduction = process.env.NODE_ENV === "production";

// GET /chat/messages
const fetchMessages = async (req, res) => {
    try {
        let userId = null;
        const accessToken = req.cookies?.AccessToken;

        if (accessToken) {
            try {
                const decoded = jwt.verify(accessToken, SECRET_ACCESS_TOKEN);
                userId = decoded?.id ?? null;
            } catch {
                // Token hết hạn hoặc không hợp lệ -> coi như khách chưa đăng nhập
                userId = null;
            }
        }

        if (userId) {
            const [msgs] = await pool.query(
                "SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC, id ASC",
                [userId],
            );
            return res.status(200).json(msgs);
        }

        const token = req.cookies?.chat_token;
        if (!token) {
            return res.status(200).json([]);
        }

        const [msgs] = await pool.query(
            "SELECT * FROM chat_messages WHERE guest_token = ? ORDER BY created_at ASC, id ASC",
            [token],
        );
        return res.status(200).json(msgs);
    } catch (err) {
        console.error("fetchMessages error:", err);
        return res.status(500).json({
            status: "error",
            message: "Lỗi server nội bộ",
        });
    }
};

// POST /chat/send
const sendMessage = async (req, res) => {
    try {
        const { message } = req.body;

        if (!message || !String(message).trim()) {
            return res.status(400).json({
                status: "error",
                message: "Tin nhắn không được để trống.",
            });
        }

        const userMessage = String(message).trim();

        let userId = null;
        const accessToken = req.cookies?.AccessToken;

        if (accessToken) {
            try {
                const decoded = jwt.verify(accessToken, SECRET_ACCESS_TOKEN);
                userId = decoded?.id ?? null;
            } catch {
                // Token hết hạn hoặc không hợp lệ -> coi như khách chưa đăng nhập
                userId = null;
            }
        }

        // --- Xử lý guest token (cookie) ---
        let guestToken = null;
        if (!userId) {
            guestToken = req.cookies?.chat_token || null;
            if (!guestToken) {
                guestToken = `guest_${crypto.randomBytes(16).toString("hex")}`; // 32 ký tự hex
                // Lưu cookie 180 ngày
                res.cookie("chat_token", guestToken, {
                    maxAge: 30 * 24 * 60 * 60 * 1000,
                    httpOnly: true,
                    secure: isProduction,
                    sameSite: isProduction ? "none" : "strict",
                });
            }
        }

        // 1) Lưu tin nhắn user vào DB và lấy lại bản ghi vừa tạo
        const [insertUser] = await pool.query(
            `INSERT INTO chat_messages (user_id, guest_token, sender, message)
       VALUES (?, ?, 'user', ?)`,
            [userId, userId ? null : guestToken, userMessage],
        );

        const [userMsgRows] = await pool.query("SELECT * FROM chat_messages WHERE id = ? LIMIT 1", [
            insertUser.insertId,
        ]);
        const userMsg = userMsgRows[0];

        // 2) Chuẩn bị prompt từ danh sách sản phẩm laptop đang còn hàng
        const [products] = await pool.query(
            `SELECT name, price, category, cpu, card, ram, storage, screen
       FROM products
       WHERE stock > 0`,
        );

        const productList = products
            .map(
                (p) =>
                    `${p.name} - ${p.price}đ - ${p.category ?? ""} - CPU: ${p.cpu ?? ""} - GPU: ${p.card ?? ""} - RAM: ${p.ram ?? ""} - Ổ cứng: ${p.storage ?? ""} - Màn hình: ${p.screen ?? ""}`,
            )
            .join("\n");

        const prompt = `Bạn là trợ lý bán hàng cho website bán laptop.
            Dưới đây là danh sách một số sản phẩm hiện có:
            ${productList}
            Hãy trả lời ngắn gọn, trung thực, chỉ dùng thông tin trong danh sách sản phẩm nếu cần.
            Yêu cầu định dạng: Trả lời thành câu hoặc đoạn văn liền mạch bằng văn bản thuần (plain text). Tuyệt đối không sử dụng định dạng Markdown, không dùng dấu **, *, # hoặc gạch đầu dòng.`;

        // Lấy 6 tin nhắn gần nhất (trừ tin vừa tạo để tránh lặp khi push ở dưới) và sắp xếp tăng dần
        const whereClause = userId ? "user_id = ?" : "guest_token = ?";
        const whereParam = userId ? userId : guestToken;

        const [history] = await pool.query(
            `SELECT * FROM (
         SELECT * FROM chat_messages
         WHERE ${whereClause} AND id != ?
         ORDER BY created_at DESC, id DESC
         LIMIT 6
       ) AS recent
       ORDER BY created_at ASC, id ASC`,
            [whereParam, userMsg.id],
        );

        // Chuyển lịch sử sang định dạng Gemini API
        const contents = history.map((msg) => ({
            role: msg.sender === "user" ? "user" : "model",
            parts: [{ text: msg.message }],
        }));

        // Thêm tin nhắn mới nhất của user vào cuối mảng
        contents.push({
            role: "user",
            parts: [{ text: userMessage }],
        });

        // 3) Gọi AI (Gemini)
        let aiReplyText = "Xin lỗi, hiện tại AI chưa được cấu hình.";
        const geminiApiKey = GOOGLE_GEMINI_API_KEY;

        if (geminiApiKey) {
            try {
                const url =
                    "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent";

                const payload = {
                    systemInstruction: {
                        parts: [{ text: prompt }],
                    },
                    contents,
                };

                const response = await fetch(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Goog-Api-Key": geminiApiKey,
                    },
                    body: JSON.stringify(payload),
                });

                const data = await response.json();

                if (response.ok) {
                    aiReplyText =
                        data?.candidates?.[0]?.content?.parts?.[0]?.text ??
                        "Xin lỗi, tôi chưa hiểu câu hỏi.";
                } else {
                    aiReplyText = "Xin lỗi, AI không thể xử lý lúc này.";
                    console.error("AI API error:", data);
                }
            } catch (err) {
                console.error("AI call error:", err.message);
                aiReplyText = "Xin lỗi, hiện tại không thể kết nối AI.";
            }
        }

        // 4) Lưu tin nhắn bot vào MySQL và lấy lại full object
        const [insertBot] = await pool.query(
            `INSERT INTO chat_messages (user_id, guest_token, sender, message)
       VALUES (?, ?, 'bot', ?)`,
            [userId, userId ? null : guestToken, aiReplyText],
        );

        const [botMsgRows] = await pool.query("SELECT * FROM chat_messages WHERE id = ? LIMIT 1", [
            insertBot.insertId,
        ]);
        const botMsg = botMsgRows[0];

        // 5) Trả về 2 tin nhắn vừa tạo để client append vào giao diện chat
        return res.status(200).json({
            user: userMsg,
            bot: botMsg,
        });
    } catch (err) {
        console.error("sendMessage error:", err);
        return res.status(500).json({
            status: "error",
            message: "Lỗi server nội bộ",
        });
    }
};
export { fetchMessages, sendMessage };
