const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");

// Initialize the Firebase Admin SDK so we can access Firestore.
admin.initializeApp();
const db = admin.firestore();

// Define secrets that will be provided at deployment time.  In order
// to use these secrets you must run:
//
//   firebase functions:secrets:set SENDGRID_API_KEY
//   firebase functions:secrets:set SENDER_EMAIL
//
// via the Firebase CLI.  Never hard‑code secrets into source code.
const SENDGRID_API_KEY = defineSecret("SENDGRID_API_KEY");
const SENDER_EMAIL = defineSecret("SENDER_EMAIL");

/**
 * scheduled function: dailyExpiryAlert
 *
 * Runs every day at 09:00 Asia/Kolkata.  Queries all inventory items
 * with an expiry date within the next 7 days, groups them by user,
 * then sends a summary email to each user listing the soon‑expiring
 * items.  Uses the SendGrid API via an injected secret API key.
 */
exports.dailyExpiryAlert = onSchedule(
  "0 9 * * *",
  {
    timeZone: "Asia/Kolkata",
    secrets: [SENDGRID_API_KEY, SENDER_EMAIL],
    region: "asia-south1",
  },
  async () => {
    const sgMail = require("@sendgrid/mail");
    // Retrieve secret values from the parameters API
    sgMail.setApiKey(SENDGRID_API_KEY.value());
    const sender = SENDER_EMAIL.value();

    const now = new Date();
    // Start of today (midnight)
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    // End of range: 7 days from today
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    // Query all inventory items expiring between start and end (inclusive)
    const snapshot = await db
      .collectionGroup("inventory")
      .where("expiryDate", ">=", start)
      .where("expiryDate", "<=", end)
      .get();

    // Group items by user UID
    const itemsByUser = {};
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const uid = data.ownerUid;
      if (!uid) return;
      if (!itemsByUser[uid]) {
        itemsByUser[uid] = [];
      }
      itemsByUser[uid].push({
        name: data.name || "Unnamed Item",
        expiryDate:
          data.expiryDate instanceof admin.firestore.Timestamp
            ? data.expiryDate.toDate()
            : new Date(data.expiryDate),
      });
    });

    // For each user send an email if they have any soon‑expiring items
    const promises = Object.keys(itemsByUser).map(async (uid) => {
      const items = itemsByUser[uid];
      // Retrieve the user's email from the users collection
      const userDoc = await db.collection("users").doc(uid).get();
      const userData = userDoc.data() || {};
      const email = userData.email;
      if (!email) {
        console.warn(`No email found for user ${uid}`);
        return;
      }
      // Compose a plain‑text email
      const lines = items
        .map((item) =>
          `• ${item.name} expires on ${item.expiryDate.toLocaleDateString("en-GB")}`
        )
        .join("\n");
      const message = {
        to: email,
        from: sender,
        subject: "Items expiring soon",
        text:
          "Hello,\n\n" +
          "The following items in your inventory will expire within the next 7 days:\n\n" +
          lines +
          "\n\nPlease consider using them before they expire.\n\n" +
          "Regards,\n" +
          "Your Grocery Management App",
      };
      try {
        await sgMail.send(message);
        console.log(`Expiry reminder sent to ${email}`);
      } catch (err) {
        console.error(`Failed to send email to ${email}:`, err);
      }
    });

    await Promise.all(promises);
    console.log("Daily expiry alert job completed.");
  }
);