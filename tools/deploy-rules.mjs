// Publishes firestore.rules to the Firebase project in the service-account key at $GOOGLE_APPLICATION_CREDENTIALS.
// Run by .github/workflows/firestore-rules.yml (never on Shane's PC). Uses the Admin SDK's security-rules API,
// which works with the default "firebase-adminsdk" key from Project settings -> Service accounts.
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getSecurityRules } from "firebase-admin/security-rules";

const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
const source = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
initializeApp({ credential: cert(key), projectId: key.project_id });
try {
  const rs = await getSecurityRules().releaseFirestoreRulesetFromSource(source);
  console.log(`Published rules to ${key.project_id}: ${rs.name}`);
} catch (e) {
  console.log(`::error::Couldn't publish rules to ${key.project_id}: ${e.code || ""} ${e.message}`);
  process.exit(1);
}
