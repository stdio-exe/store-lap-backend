import { Router } from "express";
import { fetchMessages, sendMessage } from "../controller/chat.controller.js";

const chatRouter = Router();

chatRouter.get("/chat/messages", fetchMessages);
chatRouter.post("/chat/send", sendMessage);

export default chatRouter;
