import { app } from "./firebase-config.js";

import {
    getAuth,
    createUserWithEmailAndPassword,
    updateProfile,
    sendEmailVerification,
    reload,
    signInWithEmailAndPassword,
    sendPasswordResetEmail,
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";

import {
    getFirestore,
    collection,
    addDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    doc,
    query,
    where,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";


// ===============================
// FIREBASE
// ===============================

const auth = getAuth(app);
const db = getFirestore(app);


// ===============================
// GLOBAL DATA
// ===============================

let expenses = [];
let currentUser = null;


// ===============================
// HELPER FUNCTIONS
// ===============================

const preferenceDefaults = { currency: "GBP", language: "en" };
let appPreferences = { ...preferenceDefaults };

function getNumberLocale() {
    return ({ en: "en-GB", es: "es-ES", fr: "fr-FR", de: "de-DE", pt: "pt-PT" })[appPreferences.language] || "en-GB";
}

function formatCurrency(amount) {
    return new Intl.NumberFormat(getNumberLocale(), {
        style: "currency",
        currency: appPreferences.currency || "GBP"
    }).format(Number(amount) || 0);
}

function loadAppPreferences() {
    try {
        const saved = JSON.parse(localStorage.getItem("expenseTrackerPreferences") || "{}");
        appPreferences = {
            currency: ["GBP", "USD", "EUR", "NGN"].includes(saved.currency) ? saved.currency : "GBP",
            language: ["en", "es", "fr", "de", "pt"].includes(saved.language) ? saved.language : "en"
        };
    } catch { appPreferences = { ...preferenceDefaults }; }
}
loadAppPreferences();


function formatDate(dateString) {
    if (!dateString) return "";

    const date = new Date(`${dateString}T00:00:00`);

    return new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric"
    }).format(date);
}


function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}


// Send users back to this page after Firebase confirms their email.
// The Firebase-hosted action page performs the actual verification.
function getVerificationActionSettings() {
    return {
        url: new URL("verify-email.html?verified=1", window.location.href).href,
        handleCodeInApp: false
    };
}


// ===============================
// SIGN UP
// ===============================

const signupForm = document.getElementById("signupForm");

if (signupForm) {
    signupForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const name = document.getElementById("signupName").value.trim();
        const email = document.getElementById("signupEmail").value.trim();
        const password = document.getElementById("signupPassword").value;
        const confirmPassword =
            document.getElementById("signupConfirmPassword").value;

        const message = document.getElementById("signupMessage");

        if (password !== confirmPassword) {
            message.textContent = "Passwords do not match.";
            message.className = "message error";
            return;
        }

        const strongPassword = password.length >= 10 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
        if (!strongPassword) {
            message.textContent = "Choose a stronger password: at least 10 characters with uppercase and lowercase letters, a number and a symbol.";
            message.className = "message error";
            return;
        }

        try {
            message.textContent = "Creating your account...";
            message.className = "message";

            const userCredential =
                await createUserWithEmailAndPassword(
                    auth,
                    email,
                    password
                );

            await updateProfile(userCredential.user, {
                displayName: name
            });

            // Keep the new account signed in on the verification screen so
            // the user can resend the email and check verification status.
            try {
                await sendEmailVerification(userCredential.user, getVerificationActionSettings());
                window.location.href = "verify-email.html";
            } catch (emailError) {
                console.error("Verification email error:", emailError);
                // The account remains signed in; the verification screen
                // will let the user try sending the email again.
                window.location.href = "verify-email.html?send=failed";
            }

        } catch (error) {
            console.error(error);

            let errorMessage = "Something went wrong.";

            if (error.code === "auth/email-already-in-use") {
                errorMessage = "An account with this email already exists.";
            } else if (error.code === "auth/invalid-email") {
                errorMessage = "Please enter a valid email address.";
            } else if (error.code === "auth/weak-password") {
                errorMessage = "Please choose a stronger password with at least 10 characters, uppercase and lowercase letters, a number and a symbol.";
            }

            message.textContent = errorMessage;
            message.className = "message error";
        }
    });
}


// ===============================
// LOGIN
// ===============================

const loginForm = document.getElementById("loginForm");
const loginMessageForVerification = document.getElementById("loginMessage");

if (
    loginMessageForVerification &&
    new URLSearchParams(window.location.search).get("verify") === "required"
) {
    loginMessageForVerification.textContent =
        "Please verify your email address before accessing your Expense Tracker account.";
    loginMessageForVerification.className = "message error";
}

if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const email = document.getElementById("loginEmail").value.trim();
        const password = document.getElementById("loginPassword").value;

        const message = document.getElementById("loginMessage");

        try {
            message.textContent = "Logging in...";
            message.className = "message";

            const userCredential = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            // Refresh the user's verification status before granting access.
            await reload(userCredential.user);

            if (!userCredential.user.emailVerified) {
                // Do NOT automatically send another email on every login attempt.
                // Repeated automatic sends can trigger Firebase's rate limit.
                message.textContent =
                    "Your email is not verified yet. Taking you to the verification page.";
                message.className = "message error";
                // Keep the user signed in so the verification page can check status
                // and offer a rate-limited resend button.
                window.location.href = "verify-email.html";
                return;
            }

            window.location.href = "dashboard.html";

        } catch (error) {
            console.error(error);

            message.textContent =
                "Incorrect email or password.";

            message.className = "message error";
        }
    });
}


// ===============================
// FORGOT PASSWORD
// ===============================

const forgotPasswordLink = document.getElementById("forgotPasswordLink");

if (forgotPasswordLink) {
    forgotPasswordLink.addEventListener("click", async (event) => {
        event.preventDefault();

        const emailInput = document.getElementById("loginEmail");
        const message = document.getElementById("loginMessage");
        const email = emailInput ? emailInput.value.trim() : "";

        if (!email) {
            message.textContent = "Enter your email address first, then select Forgot password.";
            message.className = "message error";
            if (emailInput) emailInput.focus();
            return;
        }

        try {
            message.textContent = "Sending password reset email...";
            message.className = "message";

            await sendPasswordResetEmail(auth, email);

            message.textContent = "If an account exists for that email, a password reset email has been sent. Check your inbox and spam folder.";
            message.className = "message success";
        } catch (error) {
            console.error("Password reset error:", error);
            let errorMessage = "We couldn't send the reset email. Please check the email address and try again.";
            if (error.code === "auth/invalid-email") {
                errorMessage = "Please enter a valid email address.";
            } else if (error.code === "auth/too-many-requests") {
                errorMessage = "Too many attempts. Please wait a while and try again.";
            }
            message.textContent = errorMessage;
            message.className = "message error";
        }
    });
}


// ===============================
// EMAIL VERIFICATION SCREEN
// ===============================

if (document.body.dataset.page === "verify-email") {
    const verifyEmailAddress = document.getElementById("verifyEmailAddress");
    const verifyStatusMessage = document.getElementById("verifyStatusMessage");
    const resendVerificationButton = document.getElementById("resendVerificationButton");
    const checkVerificationButton = document.getElementById("checkVerificationButton");
    const verificationSignInHint = document.getElementById("verificationSignInHint");
    let verificationCheckInProgress = false;
    let redirectingToDashboard = false;
    let resendCooldownInterval = null;
    const RESEND_COOLDOWN_MS = 60 * 1000;
    const RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;
    const resendCooldownKey = () => `expenseTrackerVerificationCooldown:${auth.currentUser?.uid || "unknown"}`;

    function startResendCooldown(durationMs) {
        const until = Date.now() + durationMs;
        localStorage.setItem(resendCooldownKey(), String(until));
        updateResendCooldown();
        if (resendCooldownInterval) clearInterval(resendCooldownInterval);
        resendCooldownInterval = setInterval(updateResendCooldown, 1000);
    }

    function updateResendCooldown() {
        const until = Number(localStorage.getItem(resendCooldownKey()) || 0);
        const remaining = Math.max(0, until - Date.now());
        if (remaining <= 0) {
            if (resendCooldownInterval) clearInterval(resendCooldownInterval);
            resendCooldownInterval = null;
            if (auth.currentUser && !auth.currentUser.emailVerified) {
                resendVerificationButton.disabled = false;
                resendVerificationButton.textContent = "Resend verification email";
            }
            return;
        }
        const seconds = Math.ceil(remaining / 1000);
        const minutes = Math.floor(seconds / 60);
        const extraSeconds = seconds % 60;
        resendVerificationButton.disabled = true;
        resendVerificationButton.textContent = minutes > 0
            ? `Try again in ${minutes}:${String(extraSeconds).padStart(2, "0")}`
            : `Try again in ${extraSeconds}s`;
    }

    const setVerificationMessage = (message, type = "info") => {
        verifyStatusMessage.textContent = message;
        verifyStatusMessage.className = `verify-status ${type}`;
    };

    async function refreshVerificationStatus({ showWaitingMessage = true } = {}) {
        const user = auth.currentUser;

        if (!user) {
            if (showWaitingMessage) {
                setVerificationMessage(
                    "Your sign-in session has expired. Log in with your account to check verification again.",
                    "warning"
                );
            }
            return false;
        }

        if (verificationCheckInProgress || redirectingToDashboard) return false;
        verificationCheckInProgress = true;
        checkVerificationButton.disabled = true;
        checkVerificationButton.textContent = "Checking...";

        try {
            // reload() fetches the latest account record from Firebase.
            // Force-refreshing the ID token then updates its email_verified claim.
            await reload(user);
            await user.getIdToken(true);
            await reload(user);

            if (user.emailVerified === true) {
                resendVerificationButton.disabled = true;
                resendVerificationButton.textContent = "Email verified";
                redirectingToDashboard = true;
                setVerificationMessage(
                    "Your email is verified. Taking you to your dashboard...",
                    "success"
                );
                window.location.replace("dashboard.html");
                return true;
            }

            if (showWaitingMessage) {
                setVerificationMessage(
                    "We haven't received confirmation from Firebase yet. Open the verification link in the newest email. Once Firebase shows it as verified, this page will update automatically when you return or press the button.",
                    "warning"
                );
            }
            return false;
        } catch (error) {
            console.error("Could not refresh email verification status:", error);
            if (showWaitingMessage) {
                setVerificationMessage(
                    "We couldn't check your verification status just now. Please try again.",
                    "warning"
                );
            }
            return false;
        } finally {
            verificationCheckInProgress = false;
            if (!redirectingToDashboard) {
                checkVerificationButton.disabled = false;
                checkVerificationButton.textContent = "I've verified my email";
            }
        }
    }

    onAuthStateChanged(auth, async (user) => {
        if (!user) {
            verifyEmailAddress.textContent = "your email address";
            resendVerificationButton.disabled = true;
            checkVerificationButton.disabled = true;
            verificationSignInHint.hidden = false;
            setVerificationMessage(
                "Your sign-in session is missing. Log in to check your email status or request another verification email.",
                "warning"
            );
            return;
        }

        verifyEmailAddress.textContent = user.email || "your email address";
        verificationSignInHint.hidden = true;

        if (new URLSearchParams(window.location.search).get("send") === "failed") {
            setVerificationMessage(
                "Firebase couldn't send the first verification email. Please wait before requesting another one.",
                "warning"
            );
            // Avoid immediately repeating a request that may have hit Firebase's limit.
            if (!localStorage.getItem(resendCooldownKey())) {
                startResendCooldown(RATE_LIMIT_COOLDOWN_MS);
            }
        }
        updateResendCooldown();

        // Firebase redirects here after its hosted verification page completes.
        const params = new URLSearchParams(window.location.search);
        if (params.get("verified") === "1") {
            await refreshVerificationStatus();
        } else {
            // Also catch an already-verified account when the page is reopened.
            await refreshVerificationStatus({ showWaitingMessage: false });
        }
    });

    resendVerificationButton.addEventListener("click", async () => {
        const user = auth.currentUser;

        if (!user) {
            setVerificationMessage(
                "Please log in first, then return here to check your email status.",
                "warning"
            );
            return;
        }

        // Refresh first: never send another email if the address is already verified.
        try {
            await reload(user);
            if (user.emailVerified) {
                await refreshVerificationStatus();
                return;
            }
        } catch (error) {
            console.error("Could not check verification before resending:", error);
            setVerificationMessage("We couldn't check your account just now. Please try again later.", "warning");
            return;
        }

        const savedUntil = Number(localStorage.getItem(resendCooldownKey()) || 0);
        if (savedUntil > Date.now()) {
            updateResendCooldown();
            setVerificationMessage("Please wait for the resend countdown to finish before requesting another email.", "warning");
            return;
        }

        resendVerificationButton.disabled = true;
        resendVerificationButton.textContent = "Sending email...";

        try {
            await sendEmailVerification(user, getVerificationActionSettings());
            startResendCooldown(RESEND_COOLDOWN_MS);
            setVerificationMessage(
                "A verification email has been sent. Open the newest message. Check your spam or junk folder if it doesn't appear.",
                "success"
            );
        } catch (error) {
            console.error("Could not resend verification email:", error);
            if (error.code === "auth/too-many-requests") {
                startResendCooldown(RATE_LIMIT_COOLDOWN_MS);
                setVerificationMessage(
                    "Firebase has temporarily limited verification emails because too many were requested. Please wait before trying again. The countdown helps prevent another request, but only Firebase can lift its temporary limit.",
                    "warning"
                );
            } else {
                startResendCooldown(RESEND_COOLDOWN_MS);
                setVerificationMessage(
                    "We couldn't send the email just now. Please wait a minute before trying again.",
                    "warning"
                );
            }
        }
    });

    checkVerificationButton.addEventListener("click", () => refreshVerificationStatus());

    // Re-check when the user returns from the email app or verification tab.
    window.addEventListener("focus", () => refreshVerificationStatus({ showWaitingMessage: false }));
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            refreshVerificationStatus({ showWaitingMessage: false });
        }
    });
}


// ===============================
// DASHBOARD AUTHENTICATION
// ===============================

if (document.body.dataset.page === "dashboard") {

    onAuthStateChanged(auth, async (user) => {

        if (!user) {
            window.location.href = "index.html";
            return;
        }

        // A dashboard session is allowed only for verified email addresses.
        try {
            await reload(user);
        } catch (error) {
            console.error("Could not refresh account status:", error);
            await signOut(auth);
            window.location.href = "index.html";
            return;
        }

        if (!user.emailVerified) {
            await signOut(auth);
            window.location.href = "index.html?verify=required";
            return;
        }

        currentUser = user;

        // User information
        const userName = document.getElementById("userName");
        const userEmail = document.getElementById("userEmail");
        const userAvatar = document.getElementById("userAvatar");

        const settingsName =
            document.getElementById("settingsName");

        const settingsEmail =
            document.getElementById("settingsEmail");

        if (userName) {
            userName.textContent =
                user.displayName || "User";
        }

        if (userEmail) {
            userEmail.textContent =
                user.email || "";
        }

        if (settingsName) {
            settingsName.textContent =
                user.displayName || "User";
        }

        if (settingsEmail) {
            settingsEmail.textContent =
                user.email || "";
        }

        if (userAvatar) {
            const name =
                user.displayName || user.email || "U";

            userAvatar.textContent =
                name.charAt(0).toUpperCase();
        }

        // Set today's date
        const dateInput =
            document.getElementById("expenseDate");

        if (dateInput && !dateInput.value) {
            dateInput.value =
                new Date().toISOString().split("T")[0];
        }

        // Load Firestore expenses
        await loadExpenses();
    });
}


// ===============================
// LOAD EXPENSES FROM FIRESTORE
// ===============================

async function loadExpenses() {

    if (!currentUser) return;

    try {

        const expensesRef =
            collection(db, "expenses");

        const expensesQuery =
            query(
                expensesRef,
                where("userId", "==", currentUser.uid)
            );

        const snapshot =
            await getDocs(expensesQuery);

        expenses = snapshot.docs.map((expenseDoc) => ({
            id: expenseDoc.id,
            ...expenseDoc.data()
        }));

        // Sort newest first
        expenses.sort((a, b) => {

            const dateA =
                new Date(`${a.date}T00:00:00`);

            const dateB =
                new Date(`${b.date}T00:00:00`);

            return dateB - dateA;
        });

        renderExpenses();
        updateDashboard();
        renderAnalytics();

    } catch (error) {

        console.error(
            "Error loading expenses:",
            error
        );
    }
}


// ===============================
// ADD EXPENSE
// ===============================

const expenseForm =
    document.getElementById("expenseForm");

if (expenseForm) {

    expenseForm.addEventListener("submit", async (event) => {

        event.preventDefault();

        if (!currentUser) {
            alert("You must be logged in.");
            return;
        }

        const name =
            document.getElementById("expenseName").value.trim();

        const amount =
            Number(
                document.getElementById("expenseAmount").value
            );

        const category =
            document.getElementById("expenseCategory").value;

        const date =
            document.getElementById("expenseDate").value;

        const description =
            document.getElementById("expenseDescription").value.trim();

        if (!name || !amount || !category || !date) {
            alert("Please complete all required fields.");
            return;
        }

        try {

            const expenseData = {
                userId: currentUser.uid,
                name: name,
                amount: amount,
                category: category,
                date: date,
                description: description,
                createdAt: serverTimestamp()
            };

            const docRef =
                await addDoc(
                    collection(db, "expenses"),
                    expenseData
                );

            // Add immediately to local list
            expenses.unshift({
                id: docRef.id,
                ...expenseData
            });

            expenseForm.reset();

            const dateInput =
                document.getElementById("expenseDate");

            if (dateInput) {
                dateInput.value =
                    new Date().toISOString().split("T")[0];
            }

            renderExpenses();
            updateDashboard();
            renderAnalytics();

            alert("Expense added successfully!");

        } catch (error) {

            console.error(
                "Error adding expense:",
                error
            );

            alert(
                "Could not save the expense. Check the console for details."
            );
        }
    });
}


// ===============================
// RENDER EXPENSES
// ===============================

function renderExpenses() {

    const expenseList =
        document.getElementById("expenseList");

    if (!expenseList) return;

    const searchInput =
        document.getElementById("searchInput");

    const categoryFilter =
        document.getElementById("categoryFilter");

    const sortSelect =
        document.getElementById("sortSelect");

    const searchTerm =
        searchInput?.value.toLowerCase().trim() || "";

    const selectedCategory =
        categoryFilter?.value || "all";

    const sortValue =
        sortSelect?.value || "date-desc";

    let filteredExpenses =
        expenses.filter((expense) => {

            const matchesSearch =
                expense.name
                    .toLowerCase()
                    .includes(searchTerm);

            const matchesCategory =
                selectedCategory === "all" ||
                expense.category === selectedCategory;

            return matchesSearch && matchesCategory;
        });


    // Sorting

    if (sortValue === "date-desc") {

        filteredExpenses.sort((a, b) =>
            b.date.localeCompare(a.date)
        );

    } else if (sortValue === "date-asc") {

        filteredExpenses.sort((a, b) =>
            a.date.localeCompare(b.date)
        );

    } else if (sortValue === "amount-desc") {

        filteredExpenses.sort((a, b) =>
            Number(b.amount) - Number(a.amount)
        );

    } else if (sortValue === "amount-asc") {

        filteredExpenses.sort((a, b) =>
            Number(a.amount) - Number(b.amount)
        );

    } else if (sortValue === "name-asc") {

        filteredExpenses.sort((a, b) =>
            a.name.localeCompare(b.name)
        );
    }


    if (filteredExpenses.length === 0) {

        expenseList.innerHTML = `
            <div class="empty-state">
                <h3>No expenses found</h3>
                <p>Add an expense or change your filters.</p>
            </div>
        `;

        return;
    }


    expenseList.innerHTML =
        filteredExpenses.map((expense) => {

            return `
                <div class="expense-item">

                    <div class="expense-info">

                        <div class="expense-icon">
                            ${getCategoryIcon(expense.category)}
                        </div>

                        <div>
                            <h3>
                                ${escapeHtml(expense.name)}
                            </h3>

                            <p>
                                ${escapeHtml(expense.category)}
                                •
                                ${formatDate(expense.date)}
                            </p>

                            ${
                                expense.description
                                ? `
                                    <small>
                                        ${escapeHtml(expense.description)}
                                    </small>
                                `
                                : ""
                            }
                        </div>

                    </div>

                    <div class="expense-right">

                        <strong>
                            ${formatCurrency(expense.amount)}
                        </strong>

                        <div class="expense-actions">

                            <button
                                class="edit-expense"
                                data-id="${expense.id}">
                                ✏️
                            </button>

                            <button
                                class="delete-expense"
                                data-id="${expense.id}">
                                🗑️
                            </button>

                        </div>

                    </div>

                </div>
            `;

        }).join("");


    // Delete buttons

    document
        .querySelectorAll(".delete-expense")
        .forEach((button) => {

            button.addEventListener("click", () => {
                const expense = expenses.find(
                    (item) => item.id === button.dataset.id
                );

                if (expense) {
                    openDeleteModal(expense);
                } else {
                    alert("Could not find this expense. Please refresh and try again.");
                }
            });

        });


    // Edit buttons

    document
        .querySelectorAll(".edit-expense")
        .forEach((button) => {

            button.addEventListener("click", () => {

                editExpense(button.dataset.id);

            });

        });
}


// ===============================
// CATEGORY ICONS
// ===============================

function getCategoryIcon(category) {

    const icons = {

        Food: "🍔",
        Transport: "🚗",
        Shopping: "🛍️",
        Entertainment: "🎮",
        Bills: "📄",
        Health: "💊",
        Education: "📚",
        Other: "📦"

    };

    return icons[category] || "💰";
}

// ================================
// Delete Expense Modal
// ================================

const deleteModal = document.getElementById("deleteModal");
const deleteExpenseName = document.getElementById("deleteExpenseName");
const closeDeleteModal = document.getElementById("closeDeleteModal");
const cancelDeleteModal = document.getElementById("cancelDeleteModal");
const confirmDeleteButton = document.getElementById("confirmDeleteButton");

let expenseToDelete = null;

function openDeleteModal(expense) {
    expenseToDelete = expense;

    deleteExpenseName.textContent = expense.name;

    deleteModal.classList.remove("hidden");
}

function closeDeleteExpenseModal() {
    deleteModal.classList.add("hidden");
    expenseToDelete = null;
}

if (closeDeleteModal) {
    closeDeleteModal.addEventListener(
        "click",
        closeDeleteExpenseModal
    );
}

if (cancelDeleteModal) {
    cancelDeleteModal.addEventListener(
        "click",
        closeDeleteExpenseModal
    );
}

if (deleteModal) {
    deleteModal.addEventListener("click", (event) => {
        if (event.target === deleteModal) {
            closeDeleteExpenseModal();
        }
    });
}
if (confirmDeleteButton) {
    confirmDeleteButton.addEventListener("click", async () => {
        if (!expenseToDelete) return;

        if (!currentUser) {
            alert("You must be logged in.");
            return;
        }

        const expenseId = expenseToDelete.id;

        try {
            await deleteDoc(
                doc(db, "expenses", expenseId)
            );

            expenses = expenses.filter(
                (item) => item.id !== expenseId
            );

            closeDeleteExpenseModal();

            renderExpenses();
            updateDashboard();
            renderAnalytics();

        } catch (error) {
            console.error(
                "Error deleting expense:",
                error
            );

            alert("Could not delete the expense. Please try again.");
        }
    });
}

// =========================
// EDIT EXPENSE MODAL
// =========================

const editModal = document.getElementById("editModal");
const editExpenseForm = document.getElementById("editExpenseForm");

const editExpenseId = document.getElementById("editExpenseId");
const editExpenseName = document.getElementById("editExpenseName");
const editExpenseAmount = document.getElementById("editExpenseAmount");
const editExpenseCategory = document.getElementById("editExpenseCategory");
const editExpenseDate = document.getElementById("editExpenseDate");
const editExpenseDescription = document.getElementById("editExpenseDescription");

const closeEditModal = document.getElementById("closeEditModal");
const cancelEditModal = document.getElementById("cancelEditModal");

function openEditModal(expense) {
    editExpenseId.value = expense.id;
    editExpenseName.value = expense.name || "";
    editExpenseAmount.value = expense.amount || "";
    editExpenseCategory.value = expense.category || "Other";
    editExpenseDate.value = expense.date || "";
    editExpenseDescription.value = expense.description || "";

    editModal.classList.remove("hidden");
}

function closeEditExpenseModal() {
    editModal.classList.add("hidden");
    editExpenseForm.reset();
    editExpenseId.value = "";
}

if (closeEditModal) {
    closeEditModal.addEventListener("click", closeEditExpenseModal);
}

if (cancelEditModal) {
    cancelEditModal.addEventListener("click", closeEditExpenseModal);
}

if (editModal) {
    editModal.addEventListener("click", (event) => {
        if (event.target === editModal) {
            closeEditExpenseModal();
        }
    });
}

// ===============================
// EDIT EXPENSE
// ===============================

function editExpense(id) {
    const expense = expenses.find((item) => item.id === id);

    if (!expense) return;

    openEditModal(expense);
}

// ===============================
// SAVE EDITED EXPENSE
// ===============================

if (editExpenseForm) {
    editExpenseForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!currentUser) {
            alert("You must be logged in.");
            return;
        }

        const expenseId = editExpenseId.value;

        const updatedExpense = {
            name: editExpenseName.value.trim(),
            amount: Number(editExpenseAmount.value),
            category: editExpenseCategory.value,
            date: editExpenseDate.value,
            description: editExpenseDescription.value.trim()
        };

        if (!expenseId) {
            alert("Could not find this expense.");
            return;
        }

        if (!updatedExpense.name) {
            alert("Please enter an expense name.");
            return;
        }

        if (!updatedExpense.amount || updatedExpense.amount <= 0) {
            alert("Please enter a valid amount.");
            return;
        }

        try {
            await updateDoc(
                doc(db, "expenses", expenseId),
                updatedExpense
            );

            const index = expenses.findIndex(
                (expense) => expense.id === expenseId
            );

            if (index !== -1) {
                expenses[index] = {
                    ...expenses[index],
                    ...updatedExpense
                };
            }

            closeEditExpenseModal();

            renderExpenses();
            updateDashboard();
            renderAnalytics();

        } catch (error) {
            console.error("Error updating expense:", error);
            alert("Could not update the expense. Please try again.");
        }
    });
}

// ===============================
// DASHBOARD STATS
// ===============================

function updateDashboard() {

    const total =
        expenses.reduce(
            (sum, expense) =>
                sum + Number(expense.amount || 0),
            0
        );

    const count =
        expenses.length;

    const average =
        count > 0
            ? total / count
            : 0;


    const totalAmount =
        document.getElementById("totalAmount");

    const expenseCount =
        document.getElementById("expenseCount");

    const averageAmount =
        document.getElementById("averageAmount");


    if (totalAmount) {
        totalAmount.textContent =
            formatCurrency(total);
    }

    if (expenseCount) {
        expenseCount.textContent =
            count;
    }

    if (averageAmount) {
        averageAmount.textContent =
            formatCurrency(average);
    }


    renderRecentExpenses();
}


// ===============================
// RECENT EXPENSES
// ===============================

function renderRecentExpenses() {

    const recentExpenses =
        document.getElementById("recentExpenses");

    if (!recentExpenses) return;


    const recent =
        [...expenses]
            .sort((a, b) =>
                b.date.localeCompare(a.date)
            )
            .slice(0, 5);


    if (recent.length === 0) {

        recentExpenses.innerHTML = `
            <div class="empty-state">
                <h3>No expenses yet</h3>
                <p>Your recent expenses will appear here.</p>
            </div>
        `;

        return;
    }


    recentExpenses.innerHTML =
        recent.map((expense) => {

            return `
                <div class="recent-expense">

                    <div>
                        <strong>
                            ${escapeHtml(expense.name)}
                        </strong>

                        <span>
                            ${escapeHtml(expense.category)}
                            •
                            ${formatDate(expense.date)}
                        </span>
                    </div>

                    <strong>
                        ${formatCurrency(expense.amount)}
                    </strong>

                </div>
            `;

        }).join("");
}


// ===============================
// ANALYTICS
// ===============================

function getAnalyticsExpenses() {
    const selector = document.getElementById("analyticsPeriod");
    const period = selector ? selector.value : "12m";
    if (period === "all") return expenses.slice();
    const now = new Date();
    const start = new Date(now);
    if (period === "7d") start.setDate(start.getDate() - 6);
    else if (period === "4w") start.setDate(start.getDate() - 27);
    else if (period === "12m") start.setMonth(start.getMonth() - 12);
    else if (period === "5y") start.setFullYear(start.getFullYear() - 5);
    start.setHours(0, 0, 0, 0);
    return expenses.filter(expense => {
        if (!expense.date) return false;
        const date = new Date(`${expense.date}T00:00:00`);
        return !Number.isNaN(date.getTime()) && date >= start && date <= now;
    });
}

function renderAnalytics() {
    const breakdown = document.getElementById("categoryBreakdown");
    const analyticsTotal = document.getElementById("analyticsTotal");
    const analyticsCount = document.getElementById("analyticsCount");
    if (!breakdown) return;

    const periodExpenses = getAnalyticsExpenses();
    const total = periodExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
    if (analyticsTotal) analyticsTotal.textContent = formatCurrency(total);
    if (analyticsCount) analyticsCount.textContent = periodExpenses.length;

    const categories = {};
    periodExpenses.forEach(expense => {
        const category = expense.category || "Other";
        categories[category] = (categories[category] || 0) + Number(expense.amount || 0);
    });
    const categoryEntries = Object.entries(categories).sort((a, b) => b[1] - a[1]);
    if (!categoryEntries.length) {
        breakdown.innerHTML = `<div class="empty-state"><h3>No analytics for this period</h3><p>Try a longer time range or add expenses with dates in this period.</p></div>`;
        return;
    }
    breakdown.innerHTML = categoryEntries.map(([category, amount]) => {
        const percentage = total > 0 ? (amount / total) * 100 : 0;
        return `<div class="category-row"><div class="category-header"><span>${getCategoryIcon(category)} ${escapeHtml(category)}</span><strong>${formatCurrency(amount)}</strong></div><div class="progress-bar"><div class="progress-fill" style="width: ${percentage}%"></div></div><small>${percentage.toFixed(1)}%</small></div>`;
    }).join("");
}


const analyticsPeriod = document.getElementById("analyticsPeriod");
if (analyticsPeriod) analyticsPeriod.addEventListener("change", renderAnalytics);

// ===============================
// SEARCH / FILTER / SORT
// ===============================

const searchInput =
    document.getElementById("searchInput");

const categoryFilter =
    document.getElementById("categoryFilter");

const sortSelect =
    document.getElementById("sortSelect");


if (searchInput) {
    searchInput.addEventListener(
        "input",
        renderExpenses
    );
}


if (categoryFilter) {
    categoryFilter.addEventListener(
        "change",
        renderExpenses
    );
}


if (sortSelect) {
    sortSelect.addEventListener(
        "change",
        renderExpenses
    );
}


// ===============================
// CURRENCY AND LANGUAGE PREFERENCES
// ===============================

const translations = {
    en: { dashboard: "Dashboard", expenses: "Expenses", analytics: "Analytics", settings: "Settings", dashboardSub: "Overview of your spending", expensesSub: "Add and manage your expenses", analyticsSub: "Understand where your money goes", settingsSub: "Manage your account and preferences", spent: "Total Spent", expenseCount: "Total Expenses", spendingCategory: "Spending by Category", categoryHelp: "See how your spending is divided.", summaryPeriod: "Summary period", account: "Account", appearance: "Appearance", preferences: "Preferences", security: "Account Security" },
    es: { dashboard: "Panel", expenses: "Gastos", analytics: "Análisis", settings: "Configuración", dashboardSub: "Resumen de tus gastos", expensesSub: "Añade y gestiona tus gastos", analyticsSub: "Comprende en qué gastas tu dinero", settingsSub: "Gestiona tu cuenta y preferencias", spent: "Total gastado", expenseCount: "Total de gastos", spendingCategory: "Gastos por categoría", categoryHelp: "Consulta cómo se distribuyen tus gastos.", summaryPeriod: "Periodo del resumen", account: "Cuenta", appearance: "Apariencia", preferences: "Preferencias", security: "Seguridad de la cuenta" },
    fr: { dashboard: "Tableau de bord", expenses: "Dépenses", analytics: "Analyses", settings: "Paramètres", dashboardSub: "Aperçu de vos dépenses", expensesSub: "Ajoutez et gérez vos dépenses", analyticsSub: "Comprenez où va votre argent", settingsSub: "Gérez votre compte et vos préférences", spent: "Total dépensé", expenseCount: "Nombre de dépenses", spendingCategory: "Dépenses par catégorie", categoryHelp: "Visualisez la répartition de vos dépenses.", summaryPeriod: "Période du résumé", account: "Compte", appearance: "Apparence", preferences: "Préférences", security: "Sécurité du compte" },
    de: { dashboard: "Übersicht", expenses: "Ausgaben", analytics: "Analysen", settings: "Einstellungen", dashboardSub: "Überblick über deine Ausgaben", expensesSub: "Ausgaben hinzufügen und verwalten", analyticsSub: "Sieh, wofür du Geld ausgibst", settingsSub: "Konto und Einstellungen verwalten", spent: "Gesamtausgaben", expenseCount: "Anzahl der Ausgaben", spendingCategory: "Ausgaben nach Kategorie", categoryHelp: "Sieh dir die Verteilung deiner Ausgaben an.", summaryPeriod: "Berichtszeitraum", account: "Konto", appearance: "Darstellung", preferences: "Einstellungen", security: "Kontosicherheit" },
    pt: { dashboard: "Painel", expenses: "Despesas", analytics: "Análises", settings: "Definições", dashboardSub: "Visão geral das suas despesas", expensesSub: "Adicione e gira as suas despesas", analyticsSub: "Veja onde gasta o seu dinheiro", settingsSub: "Gira a sua conta e preferências", spent: "Total gasto", expenseCount: "Total de despesas", spendingCategory: "Despesas por categoria", categoryHelp: "Veja como as suas despesas estão distribuídas.", summaryPeriod: "Período do resumo", account: "Conta", appearance: "Aparência", preferences: "Preferências", security: "Segurança da conta" }
};

function applyLanguage() {
    const t = translations[appPreferences.language] || translations.en;
    const navKeys = ["dashboard", "expenses", "analytics", "settings"];
    document.querySelectorAll(".sidebar-link").forEach(link => {
        const key = link.dataset.section;
        const textNode = Array.from(link.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        if (textNode && t[key]) {
            const firstToken = textNode.textContent.trim().split(/\s+/)[0];
            const icon = /[^\w]/.test(firstToken) ? firstToken : "";
            textNode.textContent = ` ${icon} ${t[key]} `;
        }
    });
    const sectionTitleMap = { dashboard: "dashboard", expenses: "expenses", analytics: "analytics", settings: "settings" };
    Object.entries(sectionTitleMap).forEach(([section, key]) => {
        const link = document.querySelector(`.sidebar-link[data-section="${section}"]`);
        if (link) link.setAttribute("aria-label", t[key]);
    });
    const pageTitle = document.getElementById("pageTitle");
    const pageSubtitle = document.getElementById("pageSubtitle");
    const active = document.querySelector(".sidebar-link.active")?.dataset.section || "dashboard";
    const subtitleKey = `${active}Sub`;
    if (pageTitle) pageTitle.textContent = t[active] || t.dashboard;
    if (pageSubtitle) pageSubtitle.textContent = t[subtitleKey] || t.dashboardSub;
    const textById = { analyticsTotalLabel: "spent", analyticsCountLabel: "expenseCount", analyticsCategoryTitle: "spendingCategory", analyticsCategoryHelp: "categoryHelp", analyticsPeriodLabel: "summaryPeriod" };
    Object.entries(textById).forEach(([id, key]) => { const el = document.getElementById(id); if (el) el.textContent = t[key]; });
    const settingsHeadings = document.querySelectorAll("#settingsSection .card-header h2");
    ["account", "appearance", "preferences", "security"].forEach((key, index) => { if (settingsHeadings[index]) settingsHeadings[index].textContent = t[key]; });
}

function saveAppPreferences() {
    localStorage.setItem("expenseTrackerPreferences", JSON.stringify(appPreferences));
    const saved = document.getElementById("preferencesSavedMessage");
    if (saved) saved.textContent = appPreferences.language === "en" ? "Preferences saved." : ({ es: "Preferencias guardadas.", fr: "Préférences enregistrées.", de: "Einstellungen gespeichert.", pt: "Preferências guardadas." }[appPreferences.language] || "Preferences saved.");
    applyLanguage();
    updateDashboard();
    renderExpenses();
    renderAnalytics();
}

const currencyPreference = document.getElementById("currencyPreference");
const languagePreference = document.getElementById("languagePreference");
if (currencyPreference) {
    currencyPreference.value = appPreferences.currency;
    currencyPreference.addEventListener("change", () => { appPreferences.currency = currencyPreference.value; saveAppPreferences(); });
}
if (languagePreference) {
    languagePreference.value = appPreferences.language;
    languagePreference.addEventListener("change", () => { appPreferences.language = languagePreference.value; saveAppPreferences(); });
}

// Live password strength guidance on the signup page.
const signupPasswordInput = document.getElementById("signupPassword");
if (signupPasswordInput) {
    signupPasswordInput.addEventListener("input", () => {
        const value = signupPasswordInput.value;
        const score = [value.length >= 10, /[A-Z]/.test(value), /[a-z]/.test(value), /\d/.test(value), /[^A-Za-z0-9]/.test(value)].filter(Boolean).length;
        const bar = document.getElementById("passwordStrengthBar");
        const label = document.getElementById("passwordStrengthText");
        if (bar) { bar.style.width = `${score * 20}%`; bar.dataset.strength = score >= 5 ? "strong" : score >= 3 ? "medium" : "weak"; }
        if (label) label.textContent = !value ? "Password strength: not entered" : score === 5 ? "Password strength: strong" : score >= 3 ? "Password strength: getting stronger" : "Password strength: weak";
    });
}

// ===============================
// SIDEBAR NAVIGATION
// ===============================

const sidebar = document.getElementById("sidebar");

const sidebarLinks = document.querySelectorAll(".sidebar-link");

const sections = {
    dashboard: document.getElementById("dashboardSection"),
    expenses: document.getElementById("expensesSection"),
    analytics: document.getElementById("analyticsSection"),
    settings: document.getElementById("settingsSection")
};

function showSection(sectionName) {

    // Hide every section
    Object.values(sections).forEach((section) => {
        if (section) {
            section.classList.add("hidden");
        }
    });

    // Show selected section
    const selectedSection = sections[sectionName];

    if (selectedSection) {
        selectedSection.classList.remove("hidden");
    }

    // Update active sidebar button
    sidebarLinks.forEach((link) => {
        link.classList.remove("active");

        if (link.dataset.section === sectionName) {
            link.classList.add("active");
        }
    });

    // Update page title
    const pageTitle = document.getElementById("pageTitle");
    const pageSubtitle = document.getElementById("pageSubtitle");

    const pageInfo = {
        dashboard: {
            title: "Dashboard",
            subtitle: "Overview of your spending"
        },

        expenses: {
            title: "Expenses",
            subtitle: "Add and manage your expenses"
        },

        analytics: {
            title: "Analytics",
            subtitle: "Understand where your money goes"
        },

        settings: {
            title: "Settings",
            subtitle: "Manage your account and preferences"
        }
    };

    if (pageInfo[sectionName]) {

        if (pageTitle) {
            pageTitle.textContent =
                pageInfo[sectionName].title;
        }

        if (pageSubtitle) {
            pageSubtitle.textContent =
                pageInfo[sectionName].subtitle;
        }
    }

     applyLanguage();
     closeMobileSidebar();
}


sidebarLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
        event.preventDefault();

        const sectionName = link.dataset.section;

        showSection(sectionName);
    });
});


// ===============================
// VIEW EXPENSES BUTTON
// ===============================

const viewExpensesButton =
    document.getElementById("viewExpensesButton");

if (viewExpensesButton) {

    viewExpensesButton.addEventListener(
        "click",
        () => showSection("expenses")
    );

}

// ===============================
// DASHBOARD QUICK ACTIONS
// ===============================

const quickAddExpenseButton = document.getElementById("quickAddExpense");
const quickAnalyticsButton = document.getElementById("quickAnalytics");

if (quickAddExpenseButton) {
    quickAddExpenseButton.addEventListener("click", () => {
        showSection("expenses");
        const nameInput = document.getElementById("expenseName");
        if (nameInput) nameInput.focus();
    });
}

if (quickAnalyticsButton) {
    quickAnalyticsButton.addEventListener("click", () => {
        showSection("analytics");
    });
}


// ===============================
// MOBILE SIDEBAR
// ===============================

const sidebarOverlay =
    document.getElementById("sidebarOverlay");

const menuButton =
    document.getElementById("menuButton");


function openMobileSidebar() {

    if (sidebar) {
        sidebar.classList.add("open");
    }

    if (sidebarOverlay) {
        sidebarOverlay.classList.add("show");
    }
}


function closeMobileSidebar() {

    if (sidebar) {
        sidebar.classList.remove("open");
    }

    if (sidebarOverlay) {
        sidebarOverlay.classList.remove("show");
    }
}


if (menuButton) {

    menuButton.addEventListener(
        "click",
        openMobileSidebar
    );

}


if (sidebarOverlay) {

    sidebarOverlay.addEventListener(
        "click",
        closeMobileSidebar
    );

}


// Initialise after sidebarOverlay is declared. Calling showSection earlier
// triggers a temporal-dead-zone ReferenceError inside closeMobileSidebar(),
// which stops the rest of this module and leaves later buttons unconnected.
showSection("dashboard");


// ===============================
// DARK MODE
// ===============================

const themeButton =
    document.getElementById("themeButton");


function updateThemeButton() {

    if (!themeButton) return;

    if (
        document.body.classList.contains(
            "dark-mode"
        )
    ) {

        themeButton.textContent =
            "☀️ Switch to Light Mode";

    } else {

        themeButton.textContent =
            "🌙 Switch to Dark Mode";

    }
}


const savedTheme =
    localStorage.getItem(
        "expenseTrackerTheme"
    );


if (savedTheme === "dark") {

    document.body.classList.add(
        "dark-mode"
    );

}


updateThemeButton();


if (themeButton) {

    themeButton.addEventListener(
        "click",
        () => {

            document.body.classList.toggle(
                "dark-mode"
            );


            const isDark =
                document.body.classList.contains(
                    "dark-mode"
                );


            localStorage.setItem(
                "expenseTrackerTheme",
                isDark ? "dark" : "light"
            );


            updateThemeButton();

        }
    );

}


// ===============================
// LOGOUT
// ===============================

const logoutButton =
    document.getElementById("logoutButton");


if (logoutButton) {

    logoutButton.addEventListener(
        "click",
        async () => {

            try {

                await signOut(auth);

                window.location.href =
                    "index.html";

            } catch (error) {

                console.error(
                    "Logout error:",
                    error
                );
                alert("Logout failed. Please check your connection and try again.");

            }

        }
    );

}
