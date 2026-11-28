// Load the site's published Tag Manager container on the production domain.
if (location.hostname === 'snowreprt.com' || location.hostname === 'www.snowreprt.com') {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-N5GXL8HZ';
  document.head.appendChild(script);
}
