import { Router } from "express";
import { Verify } from "../middleware/verify.js";
import { changePassword, updateUserInfo } from "../controller/user.controller.js";

const userRouter = Router();

userRouter.put("/profile/update", Verify, updateUserInfo);
userRouter.put("/password/update", Verify, changePassword);

export default userRouter;
