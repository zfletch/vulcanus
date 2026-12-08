(() => {
  "use strict";
  const key = "vulcanus.theme.v1";
  const system = matchMedia("(prefers-color-scheme: dark)");
  function saved() {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  let preference = saved();
  function apply() {
    const dark = preference === "dark" || (preference !== "light" && system.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#212122" : "#FAFAF8";
    const button = document.getElementById("theme-switch");
    if (button) {
      button.setAttribute("aria-pressed",String(dark));
      button.title = dark ? "Switch to light theme" : "Switch to dark theme";
    }
  }
  apply();
  system.addEventListener("change",apply);
  window.addEventListener("storage",event => {
    if (event.key === null || event.key === key) { preference = saved(); apply(); }
  });
  document.addEventListener("DOMContentLoaded",() => {
    apply();
    document.getElementById("theme-switch").addEventListener("click",() => {
      preference = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(key,preference); } catch { /* Keep the choice for this visit. */ }
      apply();
    });
  });
})();
