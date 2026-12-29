// Before the first drawing, so that the page does not flash in the other theme.
try { document.documentElement.dataset.theme = localStorage.getItem("hanpen-theme") || ""; } catch {}
