/* Runs before first paint (classic script in <head>): apply the saved theme so dark-mode users never see a light flash, and tint the browser / status bar to match (theme-color). */
try {
  var t = localStorage.getItem("theme"); if (t === "dark" || t === "light") document.documentElement.setAttribute("data-theme", t);
  var m = document.getElementById("m-theme"), dark = t ? t === "dark" : window.matchMedia && matchMedia("(prefers-color-scheme:dark)").matches;
  if (m) m.setAttribute("content", dark ? "#0f131b" : "#f1e5c8");
} catch (e) {}
