// PWA setup. Firebase and expense logic remain in script.js.
(() => {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js").catch((error) => {
        console.error("Service worker registration failed:", error);
      });
    });
  }
  let installPrompt;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    window.dispatchEvent(new CustomEvent("pwa-install-available"));
  });
  window.addEventListener("appinstalled", () => { installPrompt = null; });
  window.expenseTrackerInstall = async () => {
    if (!installPrompt) return false;
    installPrompt.prompt();
    const result = await installPrompt.userChoice;
    installPrompt = null;
    return result.outcome === "accepted";
  };
})();
