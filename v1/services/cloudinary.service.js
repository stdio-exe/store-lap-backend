import cloudinary from "../config/cloudinary.js";

const uploadMultipleImages = async (files) => {
    try {
        // Map each path to a Cloudinary upload promise
        const uploadPromises = files.map((file) =>
            cloudinary.uploader.upload(file.path, {
                folder: `uploads/`,
                public_id: file.originalname,
            }),
        );

        // Execute all uploads concurrently
        const results = await Promise.all(uploadPromises);

        // Extract secure URLs from the response objects
        const imgs = results.map((result) => {
            return {
                url: result.secure_url,
                public_id: result.public_id,
            };
        });
        return imgs;
    } catch (error) {
        console.error("Error uploading images:", error);
        throw error;
    }
};

const deleteMultipleImages = async (publicIds = []) => {
    const validIds = publicIds.filter(Boolean);
    if (validIds.length === 0) return;

    await Promise.allSettled(validIds.map((publicId) => cloudinary.uploader.destroy(publicId)));
};

export { uploadMultipleImages, deleteMultipleImages };
