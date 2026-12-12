export const sendResponse = (res, statusCode, message, data = null) => {
    return res.status(statusCode).json({
        success: true,
        message,
        data
    });
};

export const sendError = (res, statusCode, message, code) => {
    return res.status(statusCode).json({
        success: false,
        message,
        ...(code ? { code } : {}),
    });
};
