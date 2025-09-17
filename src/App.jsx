// App.jsx

// Requires: npm i @google/generative-ai tesseract.js react-router-dom firebase
import React, { useState, useEffect, useContext, createContext } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  Link,
  useNavigate,
} from "react-router-dom";
import { initializeApp } from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  addDoc,
  query,
  onSnapshot,
  serverTimestamp,
  deleteDoc,
  doc,
  setDoc,
  orderBy,
  Timestamp,
} from "firebase/firestore";
import { GoogleGenerativeAI } from "@google/generative-ai";
import Tesseract from "tesseract.js";

/** ------------------------------------------------------------------------
 * Firebase config
 */
const firebaseConfig = {
  apiKey: "AIzaSyDUXmyKcZ9j2l0nrXBC6vsgNxYnVYHkLDQ",
  authDomain: "smartshelf-892c7.firebaseapp.com",
  projectId: "smartshelf-892c7",
  storageBucket: "smartshelf-892c7.appspot.com",
  messagingSenderId: "769420921247",
  appId: "1:769420921247:web:74a8522d986576c63195aa",
  measurementId: "G-7N0G58ET2B",
};

// Initialize Firebase (singleton)
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/** ------------------------------------------------------------------------
 * Banner
 */
function Banner({ banner, onClose }) {
  if (!banner?.type) return null;
  const bg = banner.type === "success" ? "#E6FFFA" : "#FFEAEA";
  const fg = banner.type === "success" ? "#03695C" : "#9B1C1C";
  const bd = banner.type === "success" ? "#81E6D9" : "#FEB2B2";
  return (
    <div
      style={{
        margin: "12px 0",
        padding: "10px 14px",
        borderRadius: 8,
        fontWeight: 600,
        background: bg,
        color: fg,
        border: `1px solid ${bd}`,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
      }}
      role="status"
      aria-live="polite"
    >
      <span>{banner.text}</span>
      <button
        onClick={onClose}
        style={{
          background: "transparent",
          border: "none",
          color: fg,
          cursor: "pointer",
          fontSize: 16,
          marginLeft: 12,
        }}
        aria-label="Close notification"
      >
        ×
      </button>
    </div>
  );
}

/** ------------------------------------------------------------------------
 * AuthContext
 */
const AuthContext = createContext(null);
function useAuth() {
  return useContext(AuthContext);
}

function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setPersistence(auth, browserLocalPersistence).catch(() => {});
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setLoading(false);
      if (user) {
        try {
          await setDoc(
            doc(db, "users", user.uid),
            { email: user.email || "", createdAt: serverTimestamp() },
            { merge: true }
          );
        } catch (err) {
          console.error("Failed to ensure user document:", err);
        }
      }
    });
    return unsubscribe;
  }, []);

  const value = {
    currentUser,
    signUp: (email, password) => createUserWithEmailAndPassword(auth, email, password),
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    logout: () => signOut(auth),
    loading,
  };

  return <AuthContext.Provider value={value}>{!loading && children}</AuthContext.Provider>;
}

/** ------------------------------------------------------------------------
 * ProtectedRoute
 */
function ProtectedRoute({ children }) {
  const { currentUser } = useAuth();
  if (!currentUser) return <Navigate to="/login" replace />;
  return children;
}

/** ------------------------------------------------------------------------
 * Helpers
 */
const mapAuthError = (err) => {
  const code = err?.code || "";
  if (code.includes("auth/invalid-credential") || code.includes("auth/wrong-password")) {
    return "Incorrect email or password.";
  }
  if (code.includes("auth/user-not-found")) return "No account found for that email.";
  if (code.includes("auth/email-already-in-use")) return "That email is already registered. Try signing in.";
  if (code.includes("auth/too-many-requests")) return "Too many attempts. Please wait and try again.";
  if (code.includes("auth/network-request-failed")) return "Network error. Check your internet and try again.";
  return "Something went wrong. Please try again.";
};

function daysUntil(dateLike) {
  if (!dateLike) return null;
  const dt = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (isNaN(dt)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  dt.setHours(0, 0, 0, 0);
  const diff = Math.round((dt - today) / (1000 * 60 * 60 * 24));
  return diff;
}

/** ------------------------------------------------------------------------
 * Strong Month/Year parsing + many variants (NOV-2026, Nov.2026, 05/2026, etc.)
 * If only Month+Year are provided, we assume day = 1.
 */
const MONTHS_MAP = (() => {
  const entries = [
    ["JANUARY", 0], ["JAN", 0],
    ["FEBRUARY", 1], ["FEB", 1],
    ["MARCH", 2], ["MAR", 2],
    ["APRIL", 3], ["APR", 3],
    ["MAY", 4],
    ["JUNE", 5], ["JUN", 5],
    ["JULY", 6], ["JUL", 6],
    ["AUGUST", 7], ["AUG", 7],
    ["SEPTEMBER", 8], ["SEPT", 8], ["SEP", 8],
    ["OCTOBER", 9], ["OCT", 9],
    ["NOVEMBER", 10], ["NOV", 10],
    ["DECEMBER", 11], ["DEC", 11],
  ];
  const map = new Map();
  entries.forEach(([k, v]) => map.set(k, v));
  return map;
})();

function parseDateLoose(input) {
  if (!input) return null;
  const raw = String(input).trim();

  // Quick accept if JS Date understands it (YYYY-MM-DD etc.)
  const iso = new Date(raw);
  if (!isNaN(iso)) return iso;

  // Normalize: strip commas/extra dots, squash spaces
  const str = raw.replace(/[,]/g, " ").replace(/\s+/g, " ").trim();
  const upper = str.toUpperCase().replace(/\./g, ""); // remove dots like "JAN."

  // 1) dd/mm/yyyy or dd-mm-yyyy
  let m = upper.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const [, d, mo, y] = m;
    const yyyy = Number(y.length === 2 ? "20" + y : y);
    const mm = Number(mo) - 1;
    const dd = Number(d);
    const dt = new Date(yyyy, mm, dd);
    if (!isNaN(dt)) return dt;
  }

  // 2) mm/yyyy or mm-yy  → day = 1
  m = upper.match(/^(\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const [, mo, y] = m;
    const yyyy = y.length === 2 ? Number("20" + y) : Number(y);
    const mm = Number(mo) - 1;
    const dt = new Date(yyyy, mm, 1);
    if (!isNaN(dt)) return dt;
  }

  // 3) yyyy-mm → day = 1
  m = upper.match(/^(\d{4})[\/\-](\d{1,2})$/);
  if (m) {
    const [, y, mo] = m;
    const yyyy = Number(y);
    const mm = Number(mo) - 1;
    const dt = new Date(yyyy, mm, 1);
    if (!isNaN(dt)) return dt;
  }

  // 4) MonthName[-/. ]Year  (e.g., NOV-2026, Nov 2026, November/2026)
  m = upper.match(/^([A-Z]{3,9})[.\-\/\s]+(\d{2,4})$/);
  if (m) {
    const [, monWord, y] = m;
    const mm = MONTHS_MAP.get(monWord);
    if (mm !== undefined) {
      const yyyy = y.length === 2 ? Number("20" + y) : Number(y);
      const dt = new Date(yyyy, mm, 1);
      if (!isNaN(dt)) return dt;
    }
  }

  // 5) MonthNameYear (no separator)  e.g., NOV2026 or November2026
  m = upper.match(/^([A-Z]{3,9})(\d{2,4})$/);
  if (m) {
    const [, monWord, y] = m;
    const mm = MONTHS_MAP.get(monWord);
    if (mm !== undefined) {
      const yyyy = y.length === 2 ? Number("20" + y) : Number(y);
      const dt = new Date(yyyy, mm, 1);
      if (!isNaN(dt)) return dt;
    }
  }

  return null;
}

/** ------------------------------------------------------------------------
 * OCR utilities — extract expiry from raw text reliably
 */

// Labels
const EXP_LABELS = [
  "EXP", "EXPIRE", "EXPIRES", "EXPIRY", "EXP DATE", "EXPDATE", "EXPDT",
  "USE BY", "USE BEFORE", "BEST BEFORE", "BB", "BBE", "UB"
];
const MFG_LABELS = ["MFG", "MFD", "MFDT", "MANUFACTURED", "PKD", "PACKED", "MFD DATE"];

function hasAny(word, labels) {
  const u = word.toUpperCase();
  return labels.some(l => u.includes(l));
}

/**
 * Helper: pick latest (future-most) date from an array of Date objects.
 * If none are in the future, returns the latest overall.
 */
function pickLatestFutureOrOverall(dates) {
  if (!Array.isArray(dates) || dates.length === 0) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const future = dates.filter(d => d instanceof Date && !isNaN(d) && d.getTime() >= today.getTime());
  const arr = future.length ? future : dates.filter(d => d instanceof Date && !isNaN(d));
  if (!arr.length) return null;
  arr.sort((a, b) => a.getTime() - b.getTime());
  return arr[arr.length - 1];
}

/**
 * Updated: Find and parse the *expiry* by considering all detected dates.
 * Preference order:
 *   1) Latest future date on lines with EXP labels and NOT MFG
 *   2) Latest date (future if possible) on lines with EXP labels (even if MFG missing/ambiguous)
 *   3) Latest future date on lines NOT marked as MFG
 *   4) Latest date overall
 */
function extractExpiryFromText(fullText) {
  if (!fullText) return null;
  const text = fullText.replace(/\u00A0/g, " "); // nbsp
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

  const candidates = [];

  for (const lineRaw of lines) {
    const line = lineRaw.replace(/\s+/g, " ");
    const upper = line.toUpperCase();

    // Skip lines that only look like price/etc.
    if (/MRP|TAX|TABLET|TAB\/S|STRIPS|PCS|BATCH|LOT|QUANTITY/i.test(line)) continue;

    // collect all substrings that look like dates
    const dateLikePatterns = [
      /\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/g,             // 10-05-2027, 10/05/27
      /\b\d{2}[\/\-]\d{4}\b/g,                               // 05/2026
      /\b\d{4}[\/\-]\d{2}\b/g,                               // 2026-05
      /\b([A-Za-z]{3,9})[.\-\/\s]+(\d{2,4})\b/g,             // NOV-2026, Nov 2026, May/26
      /\b([A-Za-z]{3,9})(\d{2,4})\b/g,                       // NOV2026, November2026
    ];

    const foundDateStrings = [];
    for (const re of dateLikePatterns) {
      const m = [...upper.matchAll(re)];
      for (const match of m) foundDateStrings.push(match[0].replace(/\./g, ""));
    }

    const hasExp = hasAny(upper, EXP_LABELS);
    const hasMfg = hasAny(upper, MFG_LABELS);

    for (const ds of foundDateStrings) {
      const parsed = parseDateLoose(ds);
      if (!parsed || isNaN(parsed)) continue;
      candidates.push({ date: parsed, hasExp, hasMfg });
    }
  }

  if (candidates.length === 0) return null;

  // Buckets for prioritization
  const b1 = candidates.filter(c => c.hasExp && !c.hasMfg).map(c => c.date);
  const b2 = candidates.filter(c => c.hasExp).map(c => c.date);
  const b3 = candidates.filter(c => !c.hasMfg).map(c => c.date);
  const b4 = candidates.map(c => c.date);

  return (
    pickLatestFutureOrOverall(b1) ||
    pickLatestFutureOrOverall(b2) ||
    pickLatestFutureOrOverall(b3) ||
    pickLatestFutureOrOverall(b4) ||
    null
  );
}

/** ------------------------------------------------------------------------
 * Gemini hook (embedded key). We use it mainly for product name/category.
 */
function useGemini() {
  const EMBEDDED_GEMINI_KEY = "AIzaSyC0CKh_5QrhRsNr0U3nsvJIIk0DpKCZWuQ";

  async function fileToBase64(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  async function extractWithGemini(files) {
    const genAI = new GoogleGenerativeAI(EMBEDDED_GEMINI_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-pro" });

    const prompt =
      'You see photos of a retail product package. ' +
      'Return ONLY valid JSON with keys: "product_name", "product_category", "expiry_date". ' +
      'If expiry is printed like "EXP JAN 2028" output "2028-01-01". ' +
      'If month and year only, set day=1. If unknown use null. No extra text.';

    const parts = [];
    for (const f of files.slice(0, 4)) {
      parts.push({
        inlineData: {
          data: await fileToBase64(f),
          mimeType: f.type || "image/jpeg",
        },
      });
    }

    const res = await model.generateContent([{ text: prompt }, ...parts]);
    let text = (res?.response?.text?.() || "").trim();
    if (text.startsWith("```")) {
      text = text.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
    }
    try {
      return JSON.parse(text);
    } catch {
      const m = text.match(/\{[\s\S]*\}$/);
      if (m) return JSON.parse(m[0]);
      return { product_name: null, product_category: null, expiry_date: null };
    }
  }

  return { extractWithGemini };
}

/** ------------------------------------------------------------------------
 * OCR hook — run Tesseract on up to 4 images and return concatenated text
 */
function useOCR() {
  const [progress, setProgress] = useState(0);

  async function recognize(files) {
    setProgress(0);
    let allText = "";

    // Process sequentially for memory friendliness
    for (let i = 0; i < Math.min(files.length, 4); i++) {
      const f = files[i];
      const { data } = await Tesseract.recognize(f, "eng", {
        tessedit_char_whitelist:
          "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:-./ ",
        dpi: 300,
        logger: (m) => {
          if (m.status === "recognizing text" && m.progress != null) {
            setProgress(Math.round(((i + m.progress) / Math.min(files.length, 4)) * 100));
          }
        },
      });
      allText += "\n" + (data?.text || "");
    }
    setProgress(100);
    return allText;
  }

  return { recognize, progress };
}

/** ------------------------------------------------------------------------
 * Medicine guesser (auto-check the box when likely a medicine)
 */
function isLikelyMedicine(name = "", category = "") {
  const s = (String(name) + " " + String(category)).toLowerCase();
  const patterns = [
    /\btablet(s)?\b/, /\btab(s)?\b/, /\bcapsule(s)?\b/, /\bcap(s)?\b/,
    /\bsyrup\b/, /\bdrops?\b/, /\binjection\b/, /\bsuspension\b/,
    /\bointment\b/, /\bgel\b/, /\bcream\b/, /\bml\b/, /\bmg\b/,
    /\bmedicine\b/, /\bpharma\b/, /\brx\b/,
    /\bvitamin(s)?\b/, /\bsupplement(s)?\b/,
    /\bparacetamol\b/, /\bibuprofen\b/, /\bazithromycin\b/, /\bcetirizine\b/
  ];
  return patterns.some((p) => p.test(s));
}

/** ------------------------------------------------------------------------
 * SignupPage
 */
function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [banner, setBanner] = useState({ type: null, text: "" });
  const { signUp, currentUser } = useAuth();
  const navigate = useNavigate();

  if (currentUser) return <Navigate to="/" replace />;

  useEffect(() => {
    if (!banner.type) return;
    const t = setTimeout(() => setBanner({ type: null, text: "" }), 3500);
    return () => clearTimeout(t);
  }, [banner]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await signUp(email, password);
      setBanner({ type: "success", text: "Account created. You are now signed in." });
      navigate("/", { replace: true });
    } catch (err) {
      setError(mapAuthError(err));
      setBanner({ type: "error", text: mapAuthError(err) });
    }
  }

  return (
    <div style={styles.container}>
      <h2>Sign Up</h2>
      <Banner banner={banner} onClose={() => setBanner({ type: null, text: "" })} />
      {error && <p style={{ color: "red" }}>{error}</p>}
      <form onSubmit={handleSubmit} style={styles.form}>
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          style={styles.input}
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          style={styles.input}
        />
        <button type="submit" style={styles.button}>Register</button>
      </form>
      <p>
        Already have an account? <Link to="/login">Login</Link>
      </p>
    </div>
  );
}

/** ------------------------------------------------------------------------
 * LoginPage
 */
function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [banner, setBanner] = useState({ type: null, text: "" });
  const { signIn, currentUser } = useAuth();
  const navigate = useNavigate();

  if (currentUser) return <Navigate to="/" replace />;

  useEffect(() => {
    if (!banner.type) return;
    const t = setTimeout(() => setBanner({ type: null, text: "" }), 3000);
    return () => clearTimeout(t);
  }, [banner]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await signIn(email, password);
      setBanner({ type: "success", text: "Signed in successfully." });
      navigate("/", { replace: true });
    } catch (err) {
      const msg = mapAuthError(err);
      setError(msg);
      setBanner({ type: "error", text: msg });
    }
  }

  return (
    <div style={styles.container}>
      <h2>Login</h2>
      <Banner banner={banner} onClose={() => setBanner({ type: null, text: "" })} />
      {error && <p style={{ color: "red" }}>{error}</p>}
      <form onSubmit={handleSubmit} style={styles.form}>
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          style={styles.input}
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          style={styles.input}
        />
        <button type="submit" style={styles.button}>Login</button>
      </form>
      <p>
        Don&apos;t have an account? <Link to="/signup">Sign Up</Link>
      </p>
    </div>
  );
}

/** ------------------------------------------------------------------------
 * InventoryPage
 */
function InventoryPage() {
  const { currentUser, logout } = useAuth();
  const { extractWithGemini } = useGemini();
  const { recognize, progress } = useOCR();

  const [items, setItems] = useState([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [expiry, setExpiry] = useState("");
  const [isMedicine, setIsMedicine] = useState(false);
  const [isMedTouched, setIsMedTouched] = useState(false);
  const [units, setUnits] = useState("");
  const [dailyUse, setDailyUse] = useState("");
  const [error, setError] = useState("");
  const [banner, setBanner] = useState({ type: null, text: "" });

  const [files, setFiles] = useState([]);
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    if (!banner.type) return;
    const t = setTimeout(() => setBanner({ type: null, text: "" }), 2500);
    return () => clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    if (!currentUser) return;
    const colRef = collection(db, "users", currentUser.uid, "inventory");
    const q = query(colRef, orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = [];
      snapshot.forEach((docSnap) => docs.push({ id: docSnap.id, ...docSnap.data() }));
      setItems(docs);
    });
    return unsubscribe;
  }, [currentUser]);

  useEffect(() => {
    if (!isMedTouched) setIsMedicine(isLikelyMedicine(name, category));
  }, [name, category, isMedTouched]);

  async function handleAddItem(e) {
    e.preventDefault();
    if (!name || !category || !expiry) {
      setError("Name, category and expiry date are required.");
      return;
    }
    try {
      const expiryTs = Timestamp.fromDate(new Date(expiry));
      const data = {
        ownerUid: currentUser.uid,
        name,
        category,
        expiryDate: expiryTs,
        createdAt: serverTimestamp(),
      };
      if (isMedicine) {
        data.isMedicine = true;
        data.units = units ? Number(units) : null;
        data.dailyUse = dailyUse ? Number(dailyUse) : null;
      }
      const colRef = collection(db, "users", currentUser.uid, "inventory");
      await addDoc(colRef, data);

      setName("");
      setCategory("");
      setExpiry("");
      setIsMedicine(false);
      setIsMedTouched(false);
      setUnits("");
      setDailyUse("");
      setError("");
      setBanner({ type: "success", text: "Item added." });
    } catch (err) {
      console.error(err);
      setError(err.message || "Failed to add item.");
      setBanner({ type: "error", text: "Failed to add item." });
    }
  }

  async function handleDelete(id) {
    try {
      const docRef = doc(db, "users", currentUser.uid, "inventory", id);
      await deleteDoc(docRef);
      setBanner({ type: "success", text: "Item deleted." });
    } catch (err) {
      console.error(err);
      setBanner({ type: "error", text: "Failed to delete item." });
    }
  }

  async function handleLogout() {
    try {
      await logout();
      setItems([]);
    } catch {
      setBanner({ type: "error", text: "Logout failed. Try again." });
    }
  }

  // Helper: return the later of two dates (ignores null/invalid)
  function laterOf(a, b) {
    const da = a instanceof Date && !isNaN(a) ? a : null;
    const db = b instanceof Date && !isNaN(b) ? b : null;
    if (da && db) return da.getTime() >= db.getTime() ? da : db;
    return da || db || null;
  }

  // --- AI Scanner flow: OCR first → parse expiry (latest) ; Gemini for name/category; then take the later of OCR/Gemini dates
  async function handleExtractWithAI() {
    try {
      setError("");
      if (!files?.length) {
        setError("Please select 1–4 images of the product.");
        return;
      }
      setAiBusy(true);

      // 1) OCR
      const text = await recognize(files);

      // 2) Parse expiry from OCR text (NEW: latest/future-most date logic)
      const ocrExpiry = extractExpiryFromText(text);

      // 3) Ask Gemini (mainly for name/category; also gives a date fallback)
      const g = await extractWithGemini(files);
      const gName = g?.product_name ?? "";
      const gCat = g?.product_category ?? "";
      const gDateParsed = parseDateLoose(g?.expiry_date ?? "");

      // 4) Decide final expiry: pick the later of OCR vs Gemini (if both present)
      const finalExpiry = laterOf(ocrExpiry, gDateParsed);

      if (gName) setName(gName);
      if (gCat) setCategory(gCat);
      if (finalExpiry && !isNaN(finalExpiry)) {
        const y = finalExpiry.getFullYear();
        const m = String(finalExpiry.getMonth() + 1).padStart(2, "0");
        const d = String(finalExpiry.getDate()).padStart(2, "0");
        setExpiry(`${y}-${m}-${d}`);
      } else {
        setExpiry("");
      }

      if (!isMedTouched) setIsMedicine(isLikelyMedicine(gName, gCat));

      setBanner({
        type: finalExpiry ? "success" : "error",
        text: finalExpiry
          ? "Info extracted. Review and save."
          : "Could not read expiry confidently. Please enter it manually.",
      });
    } catch (err) {
      console.error(err);
      setBanner({ type: "error", text: "Extraction failed. Try a clearer, close-up photo." });
    } finally {
      setAiBusy(false);
    }
  }

  // --- Derived alerts
  const alerts = (() => {
    const res = { expiring: [], runningLow: [] };
    for (const it of items) {
      let exp = null;
      if (it.expiryDate?.toDate) exp = it.expiryDate.toDate();
      else if (it.expiryDate?.seconds) exp = new Date(it.expiryDate.seconds * 1000);
      else if (it.expiryDate) exp = new Date(it.expiryDate);

      const daysToExpiry = exp ? daysUntil(new Date(exp)) : null;
      if (daysToExpiry !== null && daysToExpiry <= 7) {
        res.expiring.push({ name: it.name || "Unknown", days: daysToExpiry });
      }

      if (it.isMedicine && it.units && it.dailyUse && it.dailyUse > 0) {
        let created = null;
        if (it.createdAt?.toDate) created = it.createdAt.toDate();
        else if (it.createdAt?.seconds) created = new Date(it.createdAt.seconds * 1000);
        else created = new Date();
        const daysSupply = Math.floor(Number(it.units) / Number(it.dailyUse));
        const finish = new Date(created.getTime() + daysSupply * 24 * 60 * 60 * 1000);
        const daysLeft = daysUntil(finish);
        if (daysLeft !== null && daysLeft <= 3) {
          res.runningLow.push({ name: it.name || "Unknown", days: daysLeft });
        }
      }
    }
    return res;
  })();

  return (
    <div style={{ maxWidth: "1000px", margin: "0 auto", padding: "1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2>Inventory</h2>
        <button onClick={handleLogout} style={styles.button}>Logout</button>
      </div>

      <Banner banner={banner} onClose={() => setBanner({ type: null, text: "" })} />

      {/* AI Scanner */}
      <section style={styles.card}>
        <h3 style={{ marginTop: 0 }}>AI Scanner (OCR + Gemini)</h3>
        <div style={{ marginTop: 8, color: "#555" }}>
          <small>
            Tip: Focus close on the line containing <b>EXP / EXPIRY / BEST BEFORE</b>.
          </small>
        </div>
        <div style={{ marginTop: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files || []))}
          />
          <button type="button" onClick={handleExtractWithAI} style={styles.button} disabled={aiBusy}>
            {aiBusy ? `Processing… ${progress}%` : "Extract from Images"}
          </button>
        </div>
      </section>

      {/* Add Item Form */}
      <form onSubmit={handleAddItem} style={{ marginBottom: "1.5rem" }}>
        {error && <p style={{ color: "red" }}>{error}</p>}
        <div style={styles.formRow}>
          <input
            type="text"
            placeholder="Item name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            style={styles.input}
          />
          <input
            type="text"
            placeholder="Category (e.g. snacks, medicine, juice)"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            required
            style={styles.input}
          />
          <input
            type="date"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            required
            style={styles.input}
          />
        </div>
        <div style={styles.formRow}>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <input
              type="checkbox"
              checked={isMedicine}
              onChange={(e) => {
                setIsMedicine(e.target.checked);
                setIsMedTouched(true);
              }}
            />
            Is medicine?
          </label>
          {isMedicine && (
            <>
              <input
                type="number"
                placeholder="Units in package"
                value={units}
                onChange={(e) => setUnits(e.target.value)}
                min="1"
                style={styles.input}
              />
              <input
                type="number"
                placeholder="Units per day"
                value={dailyUse}
                onChange={(e) => setDailyUse(e.target.value)}
                min="1"
                style={styles.input}
              />
            </>
          )}
        </div>
        <button type="submit" style={styles.button}>Add Item</button>
      </form>

      {/* Alerts */}
      {(alerts.expiring.length > 0 || alerts.runningLow.length > 0) && (
        <div style={{ marginBottom: "1rem" }}>
          {alerts.expiring.map((a, idx) => (
            <div key={`exp-${idx}`} style={alertStyles.card("#ED8936")}>
              <div style={alertStyles.icon("#ED8936")}><i className="fas fa-exclamation" /></div>
              <div>
                <div style={alertStyles.title}>{a.name} expiring soon</div>
                <div style={alertStyles.text}>
                  {a.days >= 0 ? `Expires in ${a.days} day(s).` : `Already expired ${Math.abs(a.days)} day(s) ago.`}
                </div>
              </div>
            </div>
          ))}
          {alerts.runningLow.map((a, idx) => (
            <div key={`low-${idx}`} style={alertStyles.card("#F56565")}>
              <div style={alertStyles.icon("#F56565")}><i className="fas fa-pills" /></div>
              <div>
                <div style={alertStyles.title}>{a.name} running low</div>
                <div style={alertStyles.text}>
                  {a.days >= 0 ? `Will run out in ${a.days} day(s).` : `Likely depleted.`}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Inventory Table */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={styles.th}>Name</th>
            <th style={styles.th}>Category</th>
            <th style={styles.th}>Expiry Date</th>
            <th style={styles.th}>Day</th>
            <th style={styles.th}>Medicine?</th>
            <th style={styles.th}>Units</th>
            <th style={styles.th}>/ Day</th>
            <th style={styles.th}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const exp =
              item.expiryDate?.toDate
                ? item.expiryDate.toDate()
                : item.expiryDate?.seconds
                ? new Date(item.expiryDate.seconds * 1000)
                : new Date(item.expiryDate);
            const expStr = isNaN(exp) ? "-" : exp.toLocaleDateString("en-GB");
            const dLeft = isNaN(exp) ? "-" : daysUntil(exp);
            return (
              <tr key={item.id}>
                <td style={styles.td}>{item.name}</td>
                <td style={styles.td}>{item.category}</td>
                <td style={styles.td}>{expStr}</td>
                <td style={styles.td}>{typeof dLeft === "number" ? dLeft : "-"}</td>
                <td style={styles.td}>{item.isMedicine ? "Yes" : "No"}</td>
                <td style={styles.td}>{item.isMedicine ? (item.units ?? "-") : "-"}</td>
                <td style={styles.td}>{item.isMedicine ? (item.dailyUse ?? "-") : "-"}</td>
                <td style={styles.td}>
                  <button onClick={() => handleDelete(item.id)} style={styles.buttonSmall}>
                    Delete
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** ------------------------------------------------------------------------
 * App (routes)
 */
function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <InventoryPage />
              </ProtectedRoute>
            }
          />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

/** ------------------------------------------------------------------------
 * Styles
 */
const styles = {
  container: {
    maxWidth: "400px",
    margin: "2rem auto",
    padding: "1.5rem",
    border: "1px solid #ddd",
    borderRadius: "8px",
    backgroundColor: "#fff",
    boxShadow: "0 2px 4px rgba(0, 0, 0, 0.1)",
  },
  card: {
    border: "1px solid #e5e7eb",
    borderRadius: 8,
    padding: "14px",
    margin: "12px 0 18px",
    background: "#fff",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "0.75rem",
  },
  formRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.75rem",
    marginBottom: "0.75rem",
  },
  input: {
    flex: "1",
    minWidth: 180,
    padding: "0.5rem",
    border: "1px solid #ccc",
    borderRadius: "4px",
  },
  button: {
    padding: "0.5rem 1rem",
    backgroundColor: "#6C63FF",
    color: "#fff",
    border: "none",
    borderRadius: "4px",
    cursor: "pointer",
  },
  buttonSmall: {
    padding: "0.25rem 0.5rem",
    backgroundColor: "#F56565",
    color: "#fff",
    border: "none",
    borderRadius: "4px",
    cursor: "pointer",
  },
  th: {
    textAlign: "left",
    padding: "0.5rem",
    borderBottom: "1px solid #ddd",
  },
  td: {
    padding: "0.5rem",
    borderBottom: "1px solid #eee",
  },
};

const alertStyles = {
  card: (color) => ({
    display: "flex",
    alignItems: "center",
    gap: "12px",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: "10px 12px",
    boxShadow: "0 2px 10px rgba(0,0,0,0.06)",
    border: `1px solid ${color}40`,
    marginBottom: 10,
  }),
  icon: (color) => ({
    width: 32,
    height: 32,
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color,
    color: "#fff",
  }),
  title: { fontWeight: 700, marginBottom: 2 },
  text: { color: "#555" },
};

export default App;
