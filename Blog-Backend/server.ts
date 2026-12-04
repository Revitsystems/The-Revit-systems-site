import app from "@/app.js";
import dotenv from "dotenv";
import { verifyTransporter } from "@/utils/sendEmail.js";
import { startScheduler } from "@/scheduler.js";

dotenv.config();

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);

  // Verify SMTP/Resend credentials at boot so misconfiguration is surfaced
  // immediately in startup logs.
  verifyTransporter();

  // Start the minute-by-minute scheduled-post publisher.
  startScheduler();
});
