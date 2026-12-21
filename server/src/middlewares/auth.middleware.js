import { getCurrentUser } from "../services/auth.service.js";
import AppError from "../utils/AppError.js";

// Ensure the user is authenticated
const requireAuth = async (req, res, next) => {
  const userId = req.session?.userId;

  // Check for an authenticated session
  if (!userId) {
    throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
  }

  // Verify that the user exists and is active
  const user = await getCurrentUser(userId);

  // Attach authenticated user to the request
  req.user = user;

  next();
};

export { requireAuth };
