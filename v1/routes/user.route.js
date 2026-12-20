import { Router } from "express";
import { Verify, VerifyAdmin } from "../middleware/verify.js";
import {
    changePassword,
    createUser,
    deleteUser,
    getAllUsers,
    updateUser,
    updateUserInfo,
} from "../controller/user.controller.js";

const userRouter = Router();
userRouter.get("/admin/user", Verify, VerifyAdmin, getAllUsers);
userRouter.delete("/admin/user", Verify, VerifyAdmin, deleteUser);
userRouter.post("/admin/user", Verify, VerifyAdmin, createUser);
userRouter.put("/admin/user", Verify, VerifyAdmin, updateUser);
userRouter.put("/profile/update", Verify, updateUserInfo);
userRouter.put("/password/update", Verify, changePassword);

export default userRouter;
