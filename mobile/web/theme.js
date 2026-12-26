'use strict';

// MD++ on Android: a theme chosen in MD++ (mobile-api.js keeps it), set on
// <html> before the page first shows, so it never starts in the other one.
try {
  const theme = localStorage.getItem('theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  /* as Android */
}
