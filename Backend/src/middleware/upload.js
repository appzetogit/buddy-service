import multer from 'multer';

const storage = multer.memoryStorage();

// 50 MB matches nginx client_max_body_size; without a limit one request could fill the server's memory.
export const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024, files: 20 } });

